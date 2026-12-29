
-- Whole groups are selected atomically. Candidate order is supplied by the existing filters.
create or replace function public.pick_complete_question_groups(p_candidate_ids uuid[],p_limit integer)
returns uuid[] language plpgsql stable security invoker set search_path='' as $$
declare picked uuid[]:='{}';g record;
begin
 if p_limit is null or p_limit not between 1 and 5000 then raise exception 'Invalid question limit';end if;
 for g in
  with requested as (select id,min(ord) ord from unnest(coalesce(p_candidate_ids,'{}'::uuid[])) with ordinality c(id,ord) group by id),
  candidates as (select q.id,q.exam_id,q.paper_id,q.subject_id,q.stimulus_group_id,q.stimulus_group_order,r.ord from requested r join public.questions q on q.id=r.id),
  blocks as (
   select exam_id,paper_id,subject_id,stimulus_group_id,case when stimulus_group_id is null then id else null end singleton,
    array_agg(id order by coalesce(stimulus_group_order,1),ord) ids,count(*) cnt,min(ord) priority,
    min(stimulus_group_order) first_order,max(stimulus_group_order) last_order,count(distinct stimulus_group_order) distinct_orders
   from candidates group by exam_id,paper_id,subject_id,stimulus_group_id,case when stimulus_group_id is null then id else null end
  )
  select b.ids,b.cnt from blocks b where b.stimulus_group_id is null or (
   b.first_order=1 and b.last_order=b.cnt and b.distinct_orders=b.cnt
   and b.cnt=(select count(*) from public.questions q where q.exam_id=b.exam_id and q.paper_id=b.paper_id and q.subject_id=b.subject_id and q.stimulus_group_id=b.stimulus_group_id)
  ) order by b.priority
 loop
  if cardinality(picked)+g.cnt<=p_limit then picked:=picked||g.ids;end if;
  if cardinality(picked)>=p_limit then exit;end if;
 end loop;
 return picked;
end $$;
revoke all on function public.pick_complete_question_groups(uuid[],integer) from public,anon,authenticated;

CREATE OR REPLACE FUNCTION public.student_start_practice_test(p_exam_id uuid, p_paper_id uuid, p_subject_id uuid DEFAULT NULL::uuid, p_unit_ids uuid[] DEFAULT NULL::uuid[], p_question_count integer DEFAULT 50, p_duration_seconds integer DEFAULT 3000, p_language_code text DEFAULT 'en'::text, p_source text DEFAULT 'all'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_student uuid:=auth.uid(); v_test_id uuid; v_attempt_id uuid; v_count integer; chosen uuid[];
begin
  if v_student is null then raise exception 'Authentication required' using errcode='28000'; end if;
  if p_question_count<1 or p_question_count>300 then raise exception 'Question count must be between 1 and 300'; end if;
  if p_duration_seconds<60 or p_duration_seconds>21600 then raise exception 'Duration must be between 1 minute and 6 hours'; end if;
  if p_source not in ('all','pyq','expected') then raise exception 'Invalid question source'; end if;

  with eligible as (
    select q.id,exists(select 1 from public.student_responses sr join public.test_questions old_tq on old_tq.id=sr.test_question_id join public.test_attempts old_a on old_a.id=sr.attempt_id
        where old_a.student_id=v_student and old_a.status in ('submitted','auto_submitted') and old_tq.question_id=q.id) seen
    from public.questions q join public.question_answer_keys k on k.question_id=q.id join public.question_version_answer_keys ak on ak.question_version_id=k.current_version_id
    where q.status='approved' and q.exam_id=p_exam_id and q.paper_id=p_paper_id
      and (p_subject_id is null or q.subject_id=p_subject_id)
      and (coalesce(cardinality(p_unit_ids),0)=0 or q.unit_id=any(p_unit_ids))
      and (p_language_code is null or q.language_code=p_language_code)
      and (p_source='all' or (p_source='pyq' and (q.source_type='previous_year' or exists(select 1 from public.test_questions tq join public.tests t on t.id=tq.test_id where tq.question_id=q.id and t.pyq_year is not null and t.status='published'))) or (p_source='expected' and q.source_type='admin_created'))
      and not exists(select 1 from public.test_questions live_tq join public.tests live_t on live_t.id=live_tq.test_id where live_tq.question_id=q.id and live_t.mode='live' and live_t.status='published' and live_t.ends_at>now())
  )
  select public.pick_complete_question_groups(array_agg(id order by seen,random()),p_question_count) into chosen from eligible;
  v_count:=cardinality(chosen);
  if v_count=0 then raise exception 'No eligible approved questions match these filters'; end if;
  insert into public.tests(exam_id,paper_id,subject_id,title,mode,creation_type,status,duration_seconds,total_marks,created_by,published_at,shuffle_questions,shuffle_options,show_solutions)
  values(p_exam_id,p_paper_id,p_subject_id,'Smart Practice','practice','generated','published',p_duration_seconds,
    (select coalesce(sum(v.default_marks),0) from unnest(chosen) c(id) join public.question_answer_keys k on k.question_id=c.id join public.question_versions v on v.id=k.current_version_id),v_student,now(),false,true,true) returning id into v_test_id;
  insert into public.test_questions(test_id,question_id,question_version_id,section_title,position,marks,negative_marks,is_compulsory)
  select v_test_id,c.id,k.current_version_id,'Practice',c.ord,v.default_marks,v.default_negative_marks,true from unnest(chosen) with ordinality c(id,ord) join public.question_answer_keys k on k.question_id=c.id join public.question_versions v on v.id=k.current_version_id order by c.ord;
  insert into public.test_question_answer_keys(test_question_id,answer_key,evaluation_rules)
  select tq.id,ak.answer_key,ak.evaluation_rules from public.test_questions tq join public.question_version_answer_keys ak on ak.question_version_id=tq.question_version_id where tq.test_id=v_test_id;
  insert into public.test_attempts(test_id,student_id,attempt_number,status,expires_at,max_score)
  values(v_test_id,v_student,1,'in_progress',now()+make_interval(secs=>p_duration_seconds),(select total_marks from public.tests where id=v_test_id)) returning id into v_attempt_id;
  insert into public.student_responses(attempt_id,test_question_id) select v_attempt_id,id from public.test_questions where test_id=v_test_id;
  return jsonb_build_object('test_id',v_test_id,'attempt_id',v_attempt_id,'question_count',v_count);
end;
$function$
;
CREATE OR REPLACE FUNCTION public.student_start_practice_test(p_exam_id uuid, p_paper_id uuid, p_subject_id uuid DEFAULT NULL::uuid, p_unit_id uuid DEFAULT NULL::uuid, p_question_count integer DEFAULT 50, p_duration_seconds integer DEFAULT 3000, p_language_code text DEFAULT 'en'::text, p_source text DEFAULT 'all'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
 return public.student_start_practice_test(p_exam_id,p_paper_id,p_subject_id,case when p_unit_id is null then null::uuid[] else array[p_unit_id] end,p_question_count,p_duration_seconds,p_language_code,p_source);
end;
$function$;

CREATE OR REPLACE FUNCTION public.student_start_quick_practice(p_kind text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
 v_student uuid := auth.uid(); v_exam uuid; v_count integer; v_target integer;
 v_duration integer; v_test uuid; v_attempt uuid; v_marks numeric;
begin
 if v_student is null then raise exception 'Authentication required' using errcode='28000'; end if;
 if p_kind not in ('ten','twenty','bookmarked','surprise') then raise exception 'Invalid quick practice mode'; end if;
 select id into v_exam from public.exams where code='UGC_NET' and is_active=true limit 1;
 if v_exam is null then raise exception 'UGC NET is not available'; end if;
 v_target := case p_kind when 'ten' then 10 when 'twenty' then 20 when 'bookmarked' then 20 else floor(random()*21)::integer+10 end;
 create temporary table if not exists mm_quick_pool(
  question_id uuid primary key, version_id uuid not null, paper_id uuid, subject_id uuid,
  marks numeric, negative_marks numeric, pick_order integer
 ) on commit drop;
 truncate pg_temp.mm_quick_pool;
 insert into pg_temp.mm_quick_pool(question_id,version_id,paper_id,subject_id,marks,negative_marks,pick_order)
 with eligible as (
 select q.id from public.questions q join public.question_answer_keys k on k.question_id=q.id join public.question_version_answer_keys ak on ak.question_version_id=k.current_version_id
 where q.exam_id=v_exam and q.status='approved'
 and (p_kind<>'bookmarked' or exists(select 1 from public.bookmarks b where b.student_id=v_student and b.question_id=q.id))
 and not exists(select 1 from public.test_questions ltq join public.tests lt on lt.id=ltq.test_id where ltq.question_id=q.id and lt.mode='live' and lt.status='published' and lt.ends_at>now())
 ), picked as (select public.pick_complete_question_groups(array_agg(id order by random()),v_target) ids from eligible)
 select q.id,v.id,q.paper_id,q.subject_id,v.default_marks,v.default_negative_marks,c.ord
 from picked cross join lateral unnest(picked.ids) with ordinality c(id,ord)
 join public.questions q on q.id=c.id join public.question_answer_keys k on k.question_id=q.id join public.question_versions v on v.id=k.current_version_id order by c.ord;
 select count(*) into v_count from pg_temp.mm_quick_pool;
 if v_count=0 then
  if p_kind='bookmarked' then raise exception 'You do not have any eligible bookmarked questions yet.'; end if;
  raise exception 'No approved questions are available for Quick Practice right now.';
 end if;
 v_duration := case p_kind when 'ten' then 600 when 'twenty' then 1200 else greatest(60,v_count*60) end;
 select coalesce(sum(marks),0) into v_marks from pg_temp.mm_quick_pool;
 insert into public.tests(exam_id,title,description,mode,creation_type,status,duration_seconds,total_marks,created_by,published_at,shuffle_questions,shuffle_options,show_solutions)
 values(v_exam,
  case p_kind when 'ten' then 'Quick Drill' when 'twenty' then 'Quick Drill' when 'bookmarked' then 'Bookmarked Practice' else 'Surprise Me' end,
  case p_kind when 'bookmarked' then 'Practice using only your bookmarked questions.' when 'surprise' then 'A random mix of questions, units, difficulty levels and question types.' else 'Mixed Paper 1 and Paper 2 quick practice.' end,
  'practice','generated','published',v_duration,v_marks,v_student,now(),true,true,true)
 returning id into v_test;
 insert into public.test_questions(test_id,question_id,question_version_id,section_title,position,marks,negative_marks,is_compulsory)
 select v_test,question_id,version_id,'Quick Practice',pick_order,marks,negative_marks,true from pg_temp.mm_quick_pool order by pick_order;
 insert into public.test_question_answer_keys(test_question_id,answer_key,evaluation_rules)
 select tq.id,ak.answer_key,ak.evaluation_rules from public.test_questions tq
 join public.question_version_answer_keys ak on ak.question_version_id=tq.question_version_id where tq.test_id=v_test;
 insert into public.test_attempts(test_id,student_id,attempt_number,status,expires_at,max_score)
 values(v_test,v_student,1,'in_progress',now()+make_interval(secs=>v_duration),v_marks) returning id into v_attempt;
 insert into public.student_responses(attempt_id,test_question_id)
 select v_attempt,id from public.test_questions where test_id=v_test;
 return jsonb_build_object('test_id',v_test,'attempt_id',v_attempt,'question_count',v_count,'duration_seconds',v_duration);
end; $function$
;

CREATE OR REPLACE FUNCTION public.student_start_analytics_focused_practice(p_paper_code text, p_unit_id uuid DEFAULT NULL::uuid, p_difficulty text DEFAULT NULL::text, p_question_count integer DEFAULT 50, p_duration_seconds integer DEFAULT 3000)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
 v_student uuid:=auth.uid();
 v_exam_id uuid;
 v_paper_id uuid;
 v_test_id uuid;
 v_attempt_id uuid;
 v_count integer;
 v_title text;
begin
 if v_student is null then raise exception 'Authentication required' using errcode='28000'; end if;
 if p_question_count<1 or p_question_count>50 then raise exception 'Question count must be between 1 and 50'; end if;
 if p_duration_seconds<>3000 then raise exception 'Focused practice duration must be 50 minutes'; end if;
 if (p_unit_id is null and (p_difficulty is null or lower(p_difficulty) not in ('easy','moderate','hard')))
   or (p_unit_id is not null and p_difficulty is not null) then
   raise exception 'Select either one unit or one difficulty level';
 end if;
 select id into v_exam_id from public.exams where code='UGC_NET' and is_active=true limit 1;
 select id into v_paper_id from public.papers where exam_id=v_exam_id and code=upper(p_paper_code) and is_active=true limit 1;
 if v_exam_id is null or v_paper_id is null then raise exception 'Selected paper is not available'; end if;
 if p_unit_id is not null and not exists(
  select 1 from public.units u join public.subjects s on s.id=u.subject_id
  where u.id=p_unit_id and s.paper_id=v_paper_id and u.is_active=true and s.is_active=true
 ) then raise exception 'Selected unit does not belong to this paper'; end if;

 create temporary table if not exists mm_analytics_focus_pool(
  question_id uuid primary key,version_id uuid,marks numeric,negative_marks numeric,pick_order integer
 ) on commit drop;
 truncate pg_temp.mm_analytics_focus_pool;
 insert into pg_temp.mm_analytics_focus_pool(question_id,version_id,marks,negative_marks,pick_order)
 with eligible as (
  select q.id,v.id version_id,v.default_marks,v.default_negative_marks,
   exists(select 1 from public.student_responses sr
    join public.test_questions old_tq on old_tq.id=sr.test_question_id
    join public.test_attempts old_a on old_a.id=sr.attempt_id
    where old_a.student_id=v_student and old_a.status in ('submitted','auto_submitted') and old_tq.question_id=q.id) seen
  from public.questions q
  join lateral(select qv.* from public.question_versions qv where qv.question_id=q.id order by qv.version_number desc limit 1)v on true
  join public.question_version_answer_keys ak on ak.question_version_id=v.id
  where q.exam_id=v_exam_id and q.paper_id=v_paper_id and q.status='approved'
   and (p_unit_id is null or q.unit_id=p_unit_id)
   and (p_difficulty is null or q.difficulty::text=lower(p_difficulty))
   and not exists(select 1 from public.test_questions live_tq join public.tests live_t on live_t.id=live_tq.test_id
    where live_tq.question_id=q.id and live_t.mode='live' and live_t.status='published' and live_t.ends_at is not null and live_t.ends_at>now())
 ), picked as (select public.pick_complete_question_groups(array_agg(id order by seen,random()),p_question_count) ids from eligible)
 select e.id,e.version_id,e.default_marks,e.default_negative_marks,c.ord from picked cross join lateral unnest(picked.ids) with ordinality c(id,ord) join eligible e on e.id=c.id order by c.ord;

 select count(*) into v_count from pg_temp.mm_analytics_focus_pool;
 if v_count=0 then raise exception 'No approved questions are available for this selection'; end if;
 v_title:=case when p_unit_id is not null then 'Unit Drill' else upper(p_difficulty)||' Difficulty Practice' end;
 insert into public.tests(exam_id,paper_id,title,description,mode,creation_type,status,duration_seconds,total_marks,created_by,published_at,shuffle_questions,shuffle_options,show_solutions)
 values(v_exam_id,v_paper_id,v_title,'Focused 50-minute practice generated from Analytics.','practice','generated','published',3000,
  (select coalesce(sum(marks),0) from pg_temp.mm_analytics_focus_pool),v_student,now(),true,true,true)
 returning id into v_test_id;

 insert into public.test_questions(test_id,question_id,question_version_id,section_title,position,marks,negative_marks,is_compulsory)
 select v_test_id,question_id,version_id,'Focused Practice',pick_order,marks,negative_marks,true
 from pg_temp.mm_analytics_focus_pool order by pick_order;
 insert into public.test_question_answer_keys(test_question_id,answer_key,evaluation_rules)
 select tq.id,ak.answer_key,ak.evaluation_rules from public.test_questions tq
 join public.question_version_answer_keys ak on ak.question_version_id=tq.question_version_id where tq.test_id=v_test_id;
 insert into public.test_attempts(test_id,student_id,attempt_number,status,expires_at,max_score)
 values(v_test_id,v_student,1,'in_progress',now()+interval '50 minutes',(select total_marks from public.tests where id=v_test_id))
 returning id into v_attempt_id;
 insert into public.student_responses(attempt_id,test_question_id)
 select v_attempt_id,id from public.test_questions where test_id=v_test_id;
 return jsonb_build_object('test_id',v_test_id,'attempt_id',v_attempt_id,'question_count',v_count,'duration_seconds',3000);
end;
$function$
;

CREATE OR REPLACE FUNCTION public.student_start_preparation_drill(p_paper_code text, p_unit_id uuid DEFAULT NULL::uuid, p_difficulty text DEFAULT NULL::text, p_unattempted boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare uid uuid:=auth.uid(); eid uuid; pid uuid; sid uuid; chosen jsonb; tid uuid; aid uuid; n integer; dur integer;
begin
 if uid is null then raise exception 'Authentication required' using errcode='28000'; end if;
 if (p_unit_id is null and coalesce(p_difficulty,'') not in ('easy','moderate','hard')) or (p_unit_id is not null and p_difficulty is not null) then raise exception 'Select one unit or difficulty'; end if;
 select e.id,p.id,s.id into eid,pid,sid from public.student_exam_preferences ep join public.exams e on e.id=ep.exam_id and e.code='UGC_NET' and e.is_active join public.papers p on p.exam_id=e.id and p.code=p_paper_code and p.is_active join public.subjects s on s.paper_id=p.id and s.exam_id=e.id and s.is_active
 where ep.student_id=uid and (p.code='PAPER_1' or (p.code='PAPER_2' and s.id=ep.selected_subject_id)) and (p_unit_id is null or exists(select 1 from public.units u where u.id=p_unit_id and u.subject_id=s.id and u.is_active)) limit 1;
 if sid is null then raise exception 'Selection not available for your exam profile'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(uid::text||':preparation-drill',0));
 with pool as (
 select q.id question_id,v.id version_id,v.default_marks marks,coalesce(v.default_negative_marks,0) negative_marks,
 exists(select 1 from public.student_responses sr join public.test_questions tq on tq.id=sr.test_question_id join public.test_attempts a on a.id=sr.attempt_id join public.tests t on t.id=a.test_id
 where tq.question_id=q.id and a.student_id=uid and a.status in ('submitted','auto_submitted') and a.score is not null and sr.is_correct is not null and sr.response is not null and sr.response not in ('null'::jsonb,'""'::jsonb,'{}'::jsonb,'[]'::jsonb)
 and (t.mode<>'live' or (a.result_published_at<=now() and (t.result_visibility in ('immediate','after_submission') or (t.result_visibility='after_window' and t.ends_at<=now()))))) seen
 from public.questions q join lateral(select * from public.question_versions vv where vv.question_id=q.id order by vv.version_number desc limit 1) v on true join public.question_version_answer_keys ak on ak.question_version_id=v.id
 where q.exam_id=eid and q.paper_id=pid and q.subject_id=sid and q.status='approved' and (p_unit_id is null or q.unit_id=p_unit_id) and (p_difficulty is null or q.difficulty::text=p_difficulty)
 and not exists(select 1 from public.test_questions lq join public.tests lt on lt.id=lq.test_id where lq.question_id=q.id and lt.mode='live' and lt.status='published' and lt.ends_at>now())
 ), picked as (select public.pick_complete_question_groups(array_agg(question_id order by seen,random()),50) ids from pool where not coalesce(p_unattempted,false) or not seen)
 select coalesce(jsonb_agg(jsonb_build_object('question_id',p.question_id,'version_id',p.version_id,'marks',p.marks,'negative_marks',p.negative_marks) order by c.ord),'[]'::jsonb) into chosen from picked cross join lateral unnest(picked.ids) with ordinality c(id,ord) join pool p on p.question_id=c.id;
 n:=jsonb_array_length(chosen);if n=0 then raise exception 'No eligible questions available for this selection';end if;
 dur:=n*60;
 insert into public.tests(exam_id,paper_id,subject_id,title,description,mode,creation_type,status,duration_seconds,total_marks,created_by,published_at,shuffle_questions,shuffle_options,show_solutions)
 values(eid,pid,sid,case when p_unit_id is not null then 'Unit Drill' else initcap(p_difficulty)||' Difficulty Practice' end,'Focused practice generated from Analytics.','practice','generated','published',dur,(select sum(x.marks) from jsonb_to_recordset(chosen) x(marks numeric)),uid,now(),true,true,true) returning id into tid;
 insert into public.test_questions(test_id,question_id,question_version_id,section_title,position,marks,negative_marks,is_compulsory)
 select tid,(c.value->>'question_id')::uuid,(c.value->>'version_id')::uuid,'Focused Practice',c.ord::integer,(c.value->>'marks')::numeric,(c.value->>'negative_marks')::numeric,true from jsonb_array_elements(chosen) with ordinality c(value,ord);
 insert into public.test_question_answer_keys(test_question_id,answer_key,evaluation_rules) select tq.id,ak.answer_key,ak.evaluation_rules from public.test_questions tq join public.question_version_answer_keys ak on ak.question_version_id=tq.question_version_id where tq.test_id=tid;
 insert into public.test_attempts(test_id,student_id,attempt_number,status,expires_at,max_score) values(tid,uid,1,'in_progress',now()+make_interval(secs=>dur),(select total_marks from public.tests where id=tid)) returning id into aid;
 insert into public.student_responses(attempt_id,test_question_id) select aid,id from public.test_questions where test_id=tid;
 return jsonb_build_object('test_id',tid,'attempt_id',aid,'question_count',n,'duration_seconds',dur);
end $function$
;

CREATE OR REPLACE FUNCTION public.student_start_smart_quiz()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_student uuid := auth.uid();
  v_test_id uuid;
  v_attempt_id uuid;
  v_count integer;
  v_duration integer;
begin
  if v_student is null then
    raise exception 'Authentication required' using errcode='28000';
  end if;

  create temporary table if not exists mm_smart_quiz_pool(
    question_id uuid primary key,
    version_id uuid not null,
    marks numeric(8,2) not null,
    negative_marks numeric(8,2) not null,
    pick_order integer not null
  ) on commit drop;
  truncate pg_temp.mm_smart_quiz_pool;

  insert into pg_temp.mm_smart_quiz_pool(question_id,version_id,marks,negative_marks,pick_order)
  with unresolved as (
    select distinct tq.question_id
    from public.student_responses sr
    join public.test_attempts a on a.id=sr.attempt_id
    join public.test_questions tq on tq.id=sr.test_question_id
    where a.student_id=v_student
      and a.status in ('submitted','auto_submitted')
      and sr.is_correct=false
      and not exists (
        select 1
        from public.student_responses good_sr
        join public.test_attempts good_a on good_a.id=good_sr.attempt_id
        join public.test_questions good_tq on good_tq.id=good_sr.test_question_id
        where good_a.student_id=v_student
          and good_a.status in ('submitted','auto_submitted')
          and good_tq.question_id=tq.question_id
          and good_sr.is_correct=true
      )
  ), quiz_pool as (
    select question_id from unresolved
    union
    select b.question_id from public.bookmarks b
    join public.questions bq on bq.id=b.question_id
    where b.student_id=v_student and bq.status='approved'
  ), expanded as (
    select distinct q.id from public.questions q join public.questions target on (
      q.id=target.id or (target.stimulus_group_id is not null and q.stimulus_group_id=target.stimulus_group_id and q.exam_id=target.exam_id and q.paper_id=target.paper_id and q.subject_id=target.subject_id))
    join quiz_pool qp on qp.question_id=target.id
    where q.status='approved' and not exists(select 1 from public.test_questions tq join public.tests t on t.id=tq.test_id where tq.question_id=q.id and t.mode='live' and t.status='published' and t.ends_at>now())
  ), latest as (
    select q.id question_id,v.id version_id,v.default_marks marks,v.default_negative_marks negative_marks
    from expanded e join public.questions q on q.id=e.id join public.question_answer_keys k on k.question_id=q.id join public.question_versions v on v.id=k.current_version_id join public.question_version_answer_keys ak on ak.question_version_id=v.id
  ), picked as (select public.pick_complete_question_groups(array_agg(question_id order by question_id),300) ids from latest)
  select l.question_id,l.version_id,l.marks,l.negative_marks,c.ord from picked cross join lateral unnest(picked.ids) with ordinality c(id,ord) join latest l on l.question_id=c.id order by c.ord;

  select count(*) into v_count from pg_temp.mm_smart_quiz_pool;
  if v_count=0 then
    raise exception 'No incorrect questions are waiting in your Personal Notebook.';
  end if;

  v_duration:=least(21600,greatest(60,v_count*60));

  insert into public.tests(
    title,description,mode,creation_type,status,duration_seconds,total_marks,
    created_by,published_at,shuffle_questions,shuffle_options,show_solutions
  )
  values(
    'Target Drill',
    'A focused quiz made from your unresolved incorrect questions in Personal Notebook.',
    'practice','generated','published',v_duration,
    (select coalesce(sum(marks),0) from pg_temp.mm_smart_quiz_pool),
    v_student,now(),false,false,true
  )
  returning id into v_test_id;

  insert into public.test_questions(
    test_id,question_id,question_version_id,section_title,position,marks,negative_marks,is_compulsory
  )
  select v_test_id,question_id,version_id,'Smart Quiz',pick_order,marks,negative_marks,true
  from pg_temp.mm_smart_quiz_pool order by pick_order;

  insert into public.test_question_answer_keys(test_question_id,answer_key,evaluation_rules)
  select tq.id,ak.answer_key,ak.evaluation_rules
  from public.test_questions tq
  join public.question_version_answer_keys ak on ak.question_version_id=tq.question_version_id
  where tq.test_id=v_test_id;

  insert into public.test_attempts(test_id,student_id,attempt_number,status,expires_at,max_score)
  values(
    v_test_id,v_student,1,'in_progress',
    now()+make_interval(secs=>v_duration),
    (select total_marks from public.tests where id=v_test_id)
  )
  returning id into v_attempt_id;

  insert into public.student_responses(attempt_id,test_question_id)
  select v_attempt_id,id from public.test_questions where test_id=v_test_id;

  return jsonb_build_object(
    'test_id',v_test_id,'attempt_id',v_attempt_id,
    'question_count',v_count,'duration_seconds',v_duration
  );
end;
$function$
;
