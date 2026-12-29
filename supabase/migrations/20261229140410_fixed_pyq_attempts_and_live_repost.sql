
-- Fixed PYQ papers are independent reattemptable assessments.
create or replace function public.student_start_fixed_pyq(p_test_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid();t public.tests%rowtype;aid uuid;attempt_no integer;n integer;
begin
 if actor is null then raise exception 'Authentication required' using errcode='28000';end if;
 select * into t from public.tests where id=p_test_id and status='published' and mode='practice' and creation_type='admin' and pyq_year is not null for share;
 if not found then raise exception 'Published PYQ unavailable';end if;
 if not exists(select 1 from public.student_exam_preferences ep join public.papers p on p.id=t.paper_id where ep.student_id=actor and ep.exam_id=t.exam_id and (p.code='PAPER_1' or ep.selected_subject_id=t.subject_id)) then raise exception 'Paper unavailable for your exam profile';end if;
 perform pg_advisory_xact_lock(hashtextextended(actor::text||':pyq:'||t.id::text,0));
 select count(*) into n from public.test_questions where test_id=t.id;
 if n=0 or n>300 then raise exception 'Paper is not ready';end if;
 select coalesce(max(attempt_number),0)+1 into attempt_no from public.test_attempts where test_id=t.id and student_id=actor;
 insert into public.test_attempts(test_id,student_id,attempt_number,status,expires_at,max_score) values(t.id,actor,attempt_no,'in_progress',now()+make_interval(secs=>t.duration_seconds),t.total_marks) returning id into aid;
 insert into public.student_responses(attempt_id,test_question_id) select aid,id from public.test_questions where test_id=t.id order by position;
 return jsonb_build_object('test_id',t.id,'attempt_id',aid,'duration_seconds',t.duration_seconds,'question_count',n);
end $$;
revoke all on function public.student_start_fixed_pyq(uuid) from public,anon;
grant execute on function public.student_start_fixed_pyq(uuid) to authenticated;

-- Repost keeps old test, attempts, version IDs, and answer snapshots unchanged.
create or replace function public.admin_repost_live_test(p_source_id uuid,p_title text,p_starts_at timestamptz,p_ends_at timestamptz,p_use_latest boolean default false)
returns uuid language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid();t public.tests%rowtype;tid uuid;tqid uuid;item record;vid uuid;n integer;reserved uuid[]:='{}';
begin
 if actor is null or not public.is_mockmaster_admin() then raise exception 'Admin access required' using errcode='42501';end if;
 if trim(coalesce(p_title,''))='' or p_starts_at is null or p_ends_at is null or p_starts_at<=now() or p_ends_at<=p_starts_at or p_use_latest is null then raise exception 'Enter a name and valid future schedule';end if;
 select * into t from public.tests where id=p_source_id and mode='live' and status='published' and ends_at<=now() for share;
 if not found then raise exception 'Only completed published live tests can be reposted';end if;
 select count(*) into n from public.test_questions where test_id=t.id;if n not between 1 and 300 then raise exception 'Source test question set unavailable';end if;
 if exists(select 1 from public.test_questions tq join public.questions q on q.id=tq.question_id where tq.test_id=t.id and q.status='archived') then raise exception 'Source contains archived questions; review before reposting';end if;
 if exists(select 1 from public.test_questions tq join public.test_questions busy on busy.question_id=tq.question_id join public.tests bt on bt.id=busy.test_id where tq.test_id=t.id and bt.mode='live' and bt.status='published' and bt.ends_at>now()) then raise exception 'Source questions are reserved by another active/upcoming live test';end if;
 insert into public.tests(exam_id,paper_id,subject_id,title,description,mode,creation_type,status,duration_seconds,total_marks,instructions,starts_at,ends_at,result_visibility,max_attempts,shuffle_questions,shuffle_options,show_solutions,created_by,source_live_test_id,test_category)
 values(t.exam_id,t.paper_id,t.subject_id,trim(p_title),t.description,'live','admin','draft',t.duration_seconds,t.total_marks,t.instructions,p_starts_at,p_ends_at,t.result_visibility,t.max_attempts,false,t.shuffle_options,t.show_solutions,actor,t.id,t.test_category) returning id into tid;
 for item in select tq.* from public.test_questions tq where tq.test_id=t.id order by position loop
  vid:=item.question_version_id;
  if p_use_latest then select current_version_id into vid from public.question_answer_keys where question_id=item.question_id;if vid is null then raise exception 'Latest version missing';end if;end if;
  insert into public.test_questions(test_id,question_id,question_version_id,section_title,position,marks,negative_marks,is_compulsory)
  values(tid,item.question_id,vid,item.section_title,item.position,item.marks,item.negative_marks,item.is_compulsory) returning id into tqid;
  if p_use_latest then insert into public.test_question_answer_keys(test_question_id,answer_key,evaluation_rules) select tqid,answer_key,evaluation_rules from public.question_version_answer_keys where question_version_id=vid;
  else insert into public.test_question_answer_keys(test_question_id,answer_key,evaluation_rules) select tqid,answer_key,evaluation_rules from public.test_question_answer_keys where test_question_id=item.id;end if;
  if not found then raise exception 'Source answer snapshot unavailable';end if;
 end loop;
 insert into public.admin_audit_logs(admin_id,action,entity_type,entity_id,details) values(actor,'live_test_reposted','test',tid,jsonb_build_object('source_test_id',t.id,'question_count',n,'use_latest',p_use_latest));
 return tid;
end $$;
revoke all on function public.admin_repost_live_test(uuid,text,timestamptz,timestamptz,boolean) from public,anon;
grant execute on function public.admin_repost_live_test(uuid,text,timestamptz,timestamptz,boolean) to authenticated;
