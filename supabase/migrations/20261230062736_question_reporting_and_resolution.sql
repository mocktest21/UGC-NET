-- Question reporting: private storage, immutable attempt references, no regrading.
create schema if not exists question_report_private;
revoke all on schema question_report_private from public,anon,authenticated;
create table question_report_private.cases(
 id uuid primary key default gen_random_uuid(),
 question_id uuid not null references public.questions(id) on delete restrict,
 reported_version_id uuid not null references public.question_versions(id) on delete restrict,
 reason text not null check(reason in ('answer_key','question','options','explanation','translation','image','syllabus','duplicate','other')),
 status text not null default 'pending' check(status in ('pending','reviewing','resolved','rejected')),
 priority text not null default 'normal' check(priority in ('normal','high','urgent')),
 resolution_kind text check(resolution_kind in ('corrected','withdrawn','rejected')),
 resolution_note text,
 corrected_version_id uuid references public.question_versions(id) on delete restrict,
 resolved_by uuid,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 resolved_at timestamptz
);
create unique index report_open_group on question_report_private.cases(reported_version_id,reason) where status in ('pending','reviewing');
create index report_cases_status on question_report_private.cases(status,updated_at desc);
create table question_report_private.reports(
 id uuid primary key default gen_random_uuid(),
 case_id uuid not null references question_report_private.cases(id) on delete restrict,
 reporter_id uuid not null references public.profiles(id) on delete cascade,
 question_id uuid not null,
 reported_version_id uuid not null,
 reason text not null,
 attempt_id uuid not null,
 test_question_id uuid not null,
 description text check(length(description)<=1000),
 created_at timestamptz not null default now(),
 unique(reporter_id,reported_version_id,reason)
);
create index reports_case on question_report_private.reports(case_id,created_at);
create index reports_student_time on question_report_private.reports(reporter_id,created_at desc);
create table question_report_private.notices(
 id uuid primary key default gen_random_uuid(),
 report_id uuid not null unique references question_report_private.reports(id) on delete cascade,
 recipient_id uuid not null references public.profiles(id) on delete cascade,
 message text not null,
 created_at timestamptz not null default now(),
 read_at timestamptz
);
create index notices_recipient on question_report_private.notices(recipient_id,created_at desc);
alter table question_report_private.cases enable row level security;
alter table question_report_private.reports enable row level security;
alter table question_report_private.notices enable row level security;
revoke all on all tables in schema question_report_private from public,anon,authenticated;
create function question_report_private.require_student() returns uuid language plpgsql security definer set search_path='' as $$
declare a uuid:=auth.uid();
begin
 if not student_admin_private.session_allowed() or not exists(select 1 from auth.users u join public.profiles p on p.id=u.id where u.id=a and coalesce(u.raw_app_meta_data->>'role','student')='student' and not u.is_anonymous) then raise exception 'Student access required' using errcode='42501'; end if;
 return a;
end $$;
create function question_report_private.require_admin() returns void language plpgsql security definer set search_path='' as $$
begin
 perform student_admin_private.require_admin();
 if not student_admin_private.session_allowed() then raise exception 'Active administrator session required' using errcode='42501'; end if;
end $$;
revoke all on all functions in schema question_report_private from public,anon,authenticated;

create function public.student_report_question(p_attempt_id uuid,p_test_question_id uuid,p_reason text,p_description text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=question_report_private.require_student(); qid uuid; vid uuid; cid uuid; rid uuid;
begin
 if p_reason is null or p_reason not in ('answer_key','question','options','explanation','translation','image','syllabus','duplicate','other') or length(coalesce(p_description,''))>1000 or (p_reason='other' and coalesce(btrim(p_description),'')='') then raise exception 'Invalid report reason or description' using errcode='22023'; end if;
 -- Require the exact question snapshot in the reporter's own attempt.
 select tq.question_id,tq.question_version_id into qid,vid
 from public.test_attempts a join public.test_questions tq on tq.test_id=a.test_id join public.student_responses sr on sr.attempt_id=a.id and sr.test_question_id=tq.id
 where a.id=p_attempt_id and a.student_id=actor and tq.id=p_test_question_id
 and ((a.status in ('submitted','auto_submitted') and a.submitted_at is not null) or
 (a.status='in_progress' and a.timer_started_at is not null and private.exam_rule_question_open(a.id,tq.id,clock_timestamp())));
 if not found then raise exception 'Question unavailable for reporting' using errcode='42501'; end if;
 perform pg_advisory_xact_lock(hashtextextended('question-report-student:'||actor::text,0));
 select id into rid from question_report_private.reports where reporter_id=actor and reported_version_id=vid and reason=p_reason;
 if found then return jsonb_build_object('report_id',rid,'accepted',true,'duplicate',true); end if;
 if (select count(*) from question_report_private.reports where reporter_id=actor and created_at>now()-interval '24 hours')>=20 then raise exception 'Daily report limit reached' using errcode='54000'; end if;
 perform pg_advisory_xact_lock(hashtextextended('question-report-case:'||vid::text||':'||p_reason,0));
 select id into cid from question_report_private.cases where reported_version_id=vid and reason=p_reason and status in ('pending','reviewing') for update;
 if not found then
 insert into question_report_private.cases(question_id,reported_version_id,reason,priority) values(qid,vid,p_reason,case when p_reason in ('answer_key','options','image') then 'high' else 'normal' end) returning id into cid;
 end if;
 insert into question_report_private.reports(case_id,reporter_id,question_id,reported_version_id,reason,attempt_id,test_question_id,description)
 values(cid,actor,qid,vid,p_reason,p_attempt_id,p_test_question_id,nullif(btrim(p_description),'')) returning id into rid;
 update question_report_private.cases set updated_at=now(),priority=case when (select count(*) from question_report_private.reports where case_id=cid)>=5 then 'urgent' else priority end where id=cid;
 return jsonb_build_object('report_id',rid,'accepted',true,'duplicate',false);
end $$;

create function public.admin_question_report_queue(p_status text default 'all',p_reason text default null,p_exam_id uuid default null,p_page integer default 1,p_size integer default 50)
returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb;
begin
 perform question_report_private.require_admin();
 if p_status is null or p_status not in ('all','pending','reviewing','resolved','rejected') then raise exception 'Invalid status' using errcode='22023'; end if;
 with base as (
 select c.id,c.question_id,c.reported_version_id,c.reason,c.status,c.priority,c.created_at,c.updated_at,q.question_key,q.exam_id,q.paper_id,q.subject_id,(select count(*) from question_report_private.reports r where r.case_id=c.id) report_count
 from question_report_private.cases c join public.questions q on q.id=c.question_id
 where (p_reason is null or c.reason=p_reason) and (p_exam_id is null or q.exam_id=p_exam_id)),
 filtered as (select * from base where p_status='all' or status=p_status),
 page as (select * from filtered order by case priority when 'urgent' then 0 when 'high' then 1 else 2 end,report_count desc,updated_at desc,id limit least(greatest(coalesce(p_size,50),1),100) offset (least(greatest(coalesce(p_page,1),1),1000000)::bigint-1)*least(greatest(coalesce(p_size,50),1),100))
 select jsonb_build_object('total',(select count(*) from filtered),'rows',coalesce((select jsonb_agg(to_jsonb(page) order by case priority when 'urgent' then 0 when 'high' then 1 else 2 end,report_count desc,updated_at desc,id) from page),'[]'::jsonb),'summary',(select jsonb_build_object('total',count(*),'pending',count(*) filter(where status='pending'),'reviewing',count(*) filter(where status='reviewing'),'resolved',count(*) filter(where status='resolved'),'rejected',count(*) filter(where status='rejected')) from base)) into result;
 return result;
end $$;

create function public.admin_question_report_detail(p_case_id uuid,p_page integer default 1)
returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb;
begin
 perform question_report_private.require_admin();
 select to_jsonb(c)||jsonb_build_object('question_key',q.question_key,'question_status',q.status,'current_version_id',k.current_version_id,'report_count',(select count(*) from question_report_private.reports where case_id=c.id),'reported_version',to_jsonb(v),'reported_answer_key',(select answer_key from public.question_version_answer_keys where question_version_id=v.id),'reports',coalesce((select jsonb_agg(to_jsonb(r) order by r.created_at desc,r.id) from (select * from question_report_private.reports where case_id=c.id order by created_at desc,id limit 50 offset (least(greatest(coalesce(p_page,1),1),1000000)::bigint-1)*50) r),'[]'::jsonb)) into result
 from question_report_private.cases c join public.questions q on q.id=c.question_id join public.question_versions v on v.id=c.reported_version_id left join public.question_answer_keys k on k.question_id=q.id where c.id=p_case_id;
 if result is null then raise exception 'Report case not found' using errcode='P0002'; end if;
 return result;
end $$;

create function public.admin_question_report_action(p_case_id uuid,p_action text,p_note text default null,p_corrected_version_id uuid default null,p_priority text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare c question_report_private.cases%rowtype; q public.questions%rowtype; current_vid uuid; current_number integer; reported_number integer; next_status text; message text; actor uuid:=auth.uid();
begin
 perform question_report_private.require_admin();
 if p_action is null or p_action not in ('review','priority','corrected','withdrawn','rejected') then raise exception 'Invalid report action' using errcode='22023'; end if;
 select * into c from question_report_private.cases where id=p_case_id for update;
 if not found then raise exception 'Report case not found' using errcode='P0002'; end if;
 if c.status in ('resolved','rejected') then raise exception 'Case already closed' using errcode='22023'; end if;
 if p_action='review' then
 update question_report_private.cases set status='reviewing',updated_at=now() where id=c.id;
 elsif p_action='priority' then
 if p_priority is null or p_priority not in ('normal','high','urgent') then raise exception 'Invalid priority' using errcode='22023'; end if;
 update question_report_private.cases set priority=p_priority,updated_at=now() where id=c.id;
 else
 if coalesce(length(btrim(p_note)),0) not between 1 and 2000 then raise exception 'Resolution reason required' using errcode='22023'; end if;
 select * into q from public.questions where id=c.question_id for update;
 if p_action='corrected' then
 select k.current_version_id,v.version_number into current_vid,current_number from public.question_answer_keys k join public.question_versions v on v.id=k.current_version_id and v.question_id=q.id join public.question_version_answer_keys vk on vk.question_version_id=v.id where k.question_id=q.id;
 select version_number into reported_number from public.question_versions where id=c.reported_version_id;
 if q.status<>'approved' or p_corrected_version_id is null or current_vid is distinct from p_corrected_version_id or current_number is null or current_number<=reported_number then raise exception 'Approve a newer corrected question version in Question Bank Studio first' using errcode='22023'; end if;
 message:='Your question report was resolved. A corrected question version is available for future practice. Previous results have not been automatically changed.';
 elsif p_action='withdrawn' then
 if q.status<>'archived' then perform public.admin_set_question_status(q.id,'archived'); end if;
 message:='Your question report was resolved. The question was withdrawn from the active question bank. Previous results have not been automatically changed.';
 else
 message:='Your question report has been reviewed and closed without a question change.';
 end if;
 next_status:=case when p_action='rejected' then 'rejected' else 'resolved' end;
 update question_report_private.cases set status=next_status,resolution_kind=p_action,resolution_note=btrim(p_note),corrected_version_id=case when p_action='corrected' then p_corrected_version_id end,resolved_by=actor,resolved_at=now(),updated_at=now() where id=c.id;
 insert into question_report_private.notices(report_id,recipient_id,message) select id,reporter_id,message from question_report_private.reports where case_id=c.id on conflict(report_id) do nothing;
 end if;
 insert into public.admin_audit_logs(admin_id,action,entity_type,entity_id,details) values(actor,'question_report_'||p_action,'question_report',c.id,jsonb_build_object('question_id',c.question_id,'reported_version_id',c.reported_version_id,'corrected_version_id',p_corrected_version_id,'reason',left(p_note,2000),'priority',p_priority));
 return jsonb_build_object('case_id',c.id,'status',(select status from question_report_private.cases where id=c.id));
end $$;

-- No answer, reporter identities, admin note or group counts are returned to students.
-- Resolution notices are withheld until the reporting attempt has released its result.
create function public.student_question_report_history(p_page integer default 1)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=question_report_private.require_student(); result jsonb;
begin
 select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc,x.report_id),'[]'::jsonb) into result from (
 select r.id report_id,r.reason,r.description,r.attempt_id,r.test_question_id,r.created_at,
 case when c.status in ('resolved','rejected') and public.student_result_released(r.attempt_id,false) then c.status when c.status='reviewing' then 'reviewing' else 'pending' end status,
 case when public.student_result_released(r.attempt_id,false) then n.id end notice_id,
 case when public.student_result_released(r.attempt_id,false) then n.message end notice,
 case when public.student_result_released(r.attempt_id,false) then n.read_at end read_at
 from question_report_private.reports r join question_report_private.cases c on c.id=r.case_id left join question_report_private.notices n on n.report_id=r.id
 where r.reporter_id=actor order by r.created_at desc,r.id limit 50 offset (least(greatest(coalesce(p_page,1),1),1000000)::bigint-1)*50
 ) x;
 return result;
end $$;
create function public.student_question_report_mark_read(p_notice_id uuid)
returns boolean language plpgsql security definer set search_path='' as $$
declare actor uuid:=question_report_private.require_student();
begin
 update question_report_private.notices n set read_at=coalesce(n.read_at,now()) from question_report_private.reports r where n.id=p_notice_id and n.recipient_id=actor and r.id=n.report_id and public.student_result_released(r.attempt_id,false);
 return found;
end $$;
revoke all on function public.student_report_question(uuid,uuid,text,text),public.admin_question_report_queue(text,text,uuid,integer,integer),public.admin_question_report_detail(uuid,integer),public.admin_question_report_action(uuid,text,text,uuid,text),public.student_question_report_history(integer),public.student_question_report_mark_read(uuid) from public,anon,authenticated;
grant execute on function public.student_report_question(uuid,uuid,text,text),public.admin_question_report_queue(text,text,uuid,integer,integer),public.admin_question_report_detail(uuid,integer),public.admin_question_report_action(uuid,text,text,uuid,text),public.student_question_report_history(integer),public.student_question_report_mark_read(uuid) to authenticated;

