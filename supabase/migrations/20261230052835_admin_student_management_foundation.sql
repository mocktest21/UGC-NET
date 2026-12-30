create schema if not exists student_admin_private;
revoke all on schema student_admin_private from public, anon, authenticated;
create table student_admin_private.notes (
 id bigint generated always as identity primary key,
 student_id uuid not null references public.profiles(id) on delete cascade,
 author_id uuid not null,
 body text not null check (length(btrim(body)) between 1 and 2000),
 created_at timestamptz not null default now()
);
alter table student_admin_private.notes enable row level security;
revoke all on student_admin_private.notes from public,anon,authenticated;
create index on student_admin_private.notes(student_id,created_at desc);
create function student_admin_private.require_admin() returns void language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or not exists(select 1 from auth.users u where u.id=auth.uid() and u.raw_app_meta_data->>'role'='admin' and (u.banned_until is null or u.banned_until<=now())) then raise exception 'Administrator access required' using errcode='42501'; end if;
end $$;
revoke all on function student_admin_private.require_admin() from public,anon,authenticated;
create function public.admin_student_directory(p_search text default '',p_exam_id uuid default null,p_status text default 'all',p_joined_after timestamptz default null,p_page integer default 1,p_size integer default 50) returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb; begin
 perform student_admin_private.require_admin();
 if p_status is null or p_status not in ('all','active','suspended') then raise exception 'Invalid status'; end if;
 with base as (select p.id,p.full_name,u.email,p.created_at,u.last_sign_in_at,case when u.banned_until>now() then 'suspended' else 'active' end as status
 from public.profiles p join auth.users u on u.id=p.id
 where coalesce(u.raw_app_meta_data->>'role','student')='student'
 and (coalesce(p_search,'')='' or position(lower(left(p_search,200)) in lower(concat_ws(' ',p.full_name,u.email,p.id::text)))>0)
 and (p_exam_id is null or exists(select 1 from public.student_exam_preferences e where e.student_id=p.id and e.exam_id=p_exam_id))
 and (p_joined_after is null or p.created_at>=p_joined_after)),
 filtered as (select * from base where p_status='all' or status=p_status),
 page as (select * from filtered order by created_at desc,id limit least(greatest(coalesce(p_size,50),1),200) offset (least(greatest(coalesce(p_page,1),1),1000000)::bigint-1)*least(greatest(coalesce(p_size,50),1),200))
 select jsonb_build_object('total',(select count(*) from filtered),'rows',coalesce((select jsonb_agg(to_jsonb(page) order by created_at desc,id) from page),'[]'::jsonb),
 'summary',(select jsonb_build_object('total',count(*),'active',count(*) filter(where status='active'),'suspended',count(*) filter(where status='suspended'),'new_this_week',count(*) filter(where created_at>=now()-interval '7 days'),'signed_in_last_7_days',count(*) filter(where last_sign_in_at>=now()-interval '7 days')) from base)) into result;
 return result; end $$;
create function public.admin_student_detail(p_student_id uuid,p_attempt_page integer default 1) returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb; begin
 perform student_admin_private.require_admin();
 select jsonb_build_object('id',p.id,'full_name',p.full_name,'email',u.email,'created_at',p.created_at,'last_sign_in_at',u.last_sign_in_at,'status',case when u.banned_until>now() then 'suspended' else 'active' end,
 'exams',coalesce((select jsonb_agg(jsonb_build_object('exam_id',e.exam_id,'exam_name',x.name,'subject_id',e.selected_subject_id)) from public.student_exam_preferences e join public.exams x on x.id=e.exam_id where e.student_id=p.id),'[]'::jsonb),
 'activity',(select jsonb_build_object('attempts',count(*),'submitted',count(*) filter(where a.submitted_at is not null),'questions_attempted',coalesce(sum(a.questions_attempted),0),'accuracy',round(100.0*sum(a.correct_count)/nullif(sum(a.questions_attempted),0),2),'study_seconds',coalesce(sum(a.time_taken_seconds),0)) from public.test_attempts a where a.student_id=p.id and a.submitted_at is not null),
 'attempts',coalesce((select jsonb_agg(to_jsonb(a) order by a.started_at desc,a.id) from (select id,test_id,status,started_at,submitted_at,score,max_score,questions_attempted,time_taken_seconds from public.test_attempts where student_id=p.id order by started_at desc,id limit 50 offset (least(greatest(coalesce(p_attempt_page,1),1),1000000)::bigint-1)*50) a),'[]'::jsonb),
 'notes',coalesce((select jsonb_agg(to_jsonb(n) order by n.created_at desc,n.id desc) from (select id,author_id,body,created_at from student_admin_private.notes where student_id=p.id order by created_at desc,id desc limit 100) n),'[]'::jsonb),
 'history',coalesce((select jsonb_agg(to_jsonb(h) order by h.created_at desc,h.id desc) from (select id,admin_id,action,created_at from public.admin_audit_logs where entity_type='student' and entity_id=p.id order by created_at desc,id desc limit 100) h),'[]'::jsonb))
 into result from public.profiles p join auth.users u on u.id=p.id where p.id=p_student_id and coalesce(u.raw_app_meta_data->>'role','student')='student';
 if result is null then raise exception 'Student not found'; end if; return result; end $$;
create function public.admin_student_add_note(p_student_id uuid,p_body text) returns bigint language plpgsql security definer set search_path='' as $$
declare note_id bigint; begin
 perform student_admin_private.require_admin();
 if not exists(select 1 from public.profiles p join auth.users u on u.id=p.id where p.id=p_student_id and coalesce(u.raw_app_meta_data->>'role','student')='student') then raise exception 'Student not found'; end if;
 insert into student_admin_private.notes(student_id,author_id,body) values(p_student_id,auth.uid(),btrim(p_body)) returning id into note_id;
 insert into public.admin_audit_logs(admin_id,action,entity_type,entity_id,details) values(auth.uid(),'student_note_added','student',p_student_id,jsonb_build_object('note_id',note_id));
 return note_id; end $$;
revoke all on function public.admin_student_directory(text,uuid,text,timestamptz,integer,integer), public.admin_student_detail(uuid,integer),public.admin_student_add_note(uuid,text) from public,anon,authenticated;
grant execute on function public.admin_student_directory(text,uuid,text,timestamptz,integer,integer),public.admin_student_detail(uuid,integer),public.admin_student_add_note(uuid,text) to authenticated;
