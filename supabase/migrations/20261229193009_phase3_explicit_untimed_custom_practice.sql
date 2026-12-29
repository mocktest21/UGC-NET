
-- Untimed is an explicit opt-in only for generated custom practice.
-- No existing timed tests or scheduled live rules are changed.
alter table public.tests drop constraint tests_duration_positive;
alter table public.tests add constraint tests_duration_valid check(duration_seconds>0 or (duration_seconds=0 and mode='practice' and creation_type='generated' and coalesce(assessment_config->>'timing','')='untimed'));

CREATE OR REPLACE FUNCTION public.student_start_assessment(p_request jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare actor uuid:=auth.uid(); req uuid; mode text; eid uuid; stid uuid; rule public.exam_rule_versions%rowtype; cfg jsonb:='{}'; defaults jsonb:='{}';
 paper_ids uuid[]; subject_ids uuid[]; unit_ids uuid[]; topic_ids uuid[]; years integer[];
 lang text; diff text; src text; target integer; duration integer; marks_override numeric; neg_override numeric; chosen uuid[]; v_count integer; total numeric; tid uuid; aid uuid; prior public.tests%rowtype; prior_aid uuid; normalized jsonb; n integer; solutions boolean; attempts integer; actual_paper uuid; actual_subject uuid; title text; timing text;
begin
 if actor is null then raise exception 'Authentication required' using errcode='28000';end if;
 if jsonb_typeof(p_request) is distinct from 'object' or pg_column_size(p_request)>50000 then raise exception 'Invalid assessment request';end if;
 if exists(select 1 from jsonb_object_keys(p_request) k where k not in ('request_id','mode','exam_id','stage_id','rule_id','paper_ids','subject_ids','unit_ids','topic_ids','years','language','difficulty','source','question_count','duration_seconds','timing')) then raise exception 'Unsupported assessment field';end if;
 req:=(p_request->>'request_id')::uuid;mode:=p_request->>'mode';eid:=(p_request->>'exam_id')::uuid;stid:=(p_request->>'stage_id')::uuid;
 if req is null or mode is null or mode not in ('quick_practice','smart_quiz','custom_test') or eid is null or stid is null then raise exception 'Select assessment mode, exam, stage and request ID';end if;
 if not public.student_context_allowed(eid,null,null) or not exists(select 1 from public.exam_stages s where s.id=stid and s.exam_id=eid) then raise exception 'Exam or stage unavailable for your profile';end if;
 perform pg_advisory_xact_lock(hashtextextended(actor::text||':assessment:'||req::text,0));
 select * into prior from public.tests where created_by=actor and assessment_request_id=req;
 if found then
  if prior.assessment_config->'request' is distinct from p_request then raise exception 'Request ID already used with different settings';end if;
  select a.id into prior_aid from public.test_attempts a where a.test_id=prior.id and a.student_id=actor order by a.attempt_number limit 1;
  return jsonb_build_object('test_id',prior.id,'attempt_id',prior_aid,'question_count',(select count(*) from public.test_questions where test_id=prior.id),'duration_seconds',prior.duration_seconds,'replayed',true,'timing_mode',coalesce(prior.assessment_config->>'timing','timed'));
 end if;
 -- Same advisory lock used by main publication paths, so new generated tests cannot race with normal live publication.
 perform pg_advisory_xact_lock(hashtextextended('phase1:publish:'||eid::text,0));
 if nullif(p_request->>'rule_id','') is not null then
  select r.* into rule from public.exam_rule_versions r join public.exam_full_length_patterns f on f.stage_id=r.stage_id and f.revision=r.pattern_revision and f.enabled where r.id=(p_request->>'rule_id')::uuid and r.stage_id=stid;
  if not found then raise exception 'Rule version unavailable for this stage';end if;
 else
  select r.* into rule from public.exam_rule_versions r join public.exam_full_length_patterns f on f.stage_id=r.stage_id and f.revision=r.pattern_revision and f.enabled where r.stage_id=stid order by r.version_number desc limit 1;
 end if;
 cfg:=coalesce(rule.rule_config,'{}'::jsonb);defaults:=coalesce(cfg->'practice_defaults'->mode,'{}'::jsonb);
 for n in 1..5 loop
  if (p_request ? (array['paper_ids','subject_ids','unit_ids','topic_ids','years'])[n]) and (jsonb_typeof(p_request->(array['paper_ids','subject_ids','unit_ids','topic_ids','years'])[n]) is distinct from 'array') then raise exception 'Filters must be arrays';end if;
  if jsonb_array_length(coalesce(p_request->(array['paper_ids','subject_ids','unit_ids','topic_ids','years'])[n],'[]'::jsonb))>300 then raise exception 'Too many filter values';end if;
 end loop;
 select coalesce(array_agg(distinct x::uuid),'{}') into paper_ids from jsonb_array_elements_text(coalesce(p_request->'paper_ids','[]')) x;
 select coalesce(array_agg(distinct x::uuid),'{}') into subject_ids from jsonb_array_elements_text(coalesce(p_request->'subject_ids','[]')) x;
 select coalesce(array_agg(distinct x::uuid),'{}') into unit_ids from jsonb_array_elements_text(coalesce(p_request->'unit_ids','[]')) x;
 select coalesce(array_agg(distinct x::uuid),'{}') into topic_ids from jsonb_array_elements_text(coalesce(p_request->'topic_ids','[]')) x;
 select coalesce(array_agg(distinct x::integer),'{}') into years from jsonb_array_elements_text(coalesce(p_request->'years','[]')) x;
 if exists(select 1 from unnest(paper_ids) x where x is null or not exists(select 1 from public.papers p where p.id=x and p.stage_id=stid and public.student_context_allowed(eid,p.id,null))) then raise exception 'Invalid paper filter';end if;
 if exists(select 1 from unnest(subject_ids) x where x is null or not exists(select 1 from public.subjects s join public.papers p on p.id=s.paper_id where s.id=x and p.stage_id=stid and (cardinality(paper_ids)=0 or p.id=any(paper_ids)) and public.student_context_allowed(eid,p.id,s.id))) then raise exception 'Invalid subject filter';end if;
 if exists(select 1 from unnest(unit_ids) x where x is null or not exists(select 1 from public.units u join public.subjects s on s.id=u.subject_id join public.papers p on p.id=s.paper_id where u.id=x and u.is_active and p.stage_id=stid and (cardinality(paper_ids)=0 or p.id=any(paper_ids)) and (cardinality(subject_ids)=0 or s.id=any(subject_ids)) and public.student_context_allowed(eid,p.id,s.id))) then raise exception 'Invalid unit filter';end if;
 if exists(select 1 from unnest(topic_ids) x where x is null or not exists(select 1 from public.topics tp join public.units u on u.id=tp.unit_id join public.subjects s on s.id=u.subject_id join public.papers p on p.id=s.paper_id where tp.id=x and tp.is_active and u.is_active and p.stage_id=stid and (cardinality(paper_ids)=0 or p.id=any(paper_ids)) and (cardinality(subject_ids)=0 or s.id=any(subject_ids)) and (cardinality(unit_ids)=0 or u.id=any(unit_ids)) and public.student_context_allowed(eid,p.id,s.id))) then raise exception 'Invalid topic filter';end if;
 src:=coalesce(p_request->>'source','all');diff:=coalesce(p_request->>'difficulty','mixed');lang:=nullif(p_request->>'language','');
 if src not in ('all','pyq','expected','unattempted','incorrect','bookmarked') or diff not in ('mixed','easy','moderate','hard') then raise exception 'Invalid source or difficulty';end if;
 if exists(select 1 from unnest(years) y where y is null or y not between 1900 and 2100) or (cardinality(years)>0 and src<>'pyq') then raise exception 'Year filters require PYQ source';end if;
 if lang is not null and (length(lang)>32 or (cfg ? 'languages' and not (cfg->'languages' ? lang))) then raise exception 'Language is not configured for this stage';end if;
 target:=coalesce((p_request->>'question_count')::integer,(defaults->>'question_count')::integer,case when mode='quick_practice' then 10 when mode='smart_quiz' then 20 else 50 end);
 timing:=coalesce(p_request->>'timing','timed');
 if timing not in ('timed','untimed') or (timing='untimed' and mode<>'custom_test') then raise exception 'Untimed mode is only supported for custom practice';end if;
 if timing='untimed' and p_request->>'duration_seconds' is not null then raise exception 'Untimed practice must not have a duration';end if;
 duration:=case when timing='untimed' then 0 else coalesce((p_request->>'duration_seconds')::integer,(defaults->>'duration_minutes')::integer*60,target*60) end;
 if target not between 1 and 300 or (timing='timed' and duration not between 60 and 21600) then raise exception 'Use 1–300 questions and a timed duration of 1–360 minutes';end if;
 -- Defaults override per-question defaults only if explicitly configured by admin.
 marks_override:=(defaults->>'marks')::numeric;neg_override:=(defaults->>'negative_marks')::numeric;
 attempts:=(defaults->>'max_attempts')::integer;solutions:=coalesce((defaults->>'show_solutions')::boolean,true);
 with base as materialized (
 select q.id,q.paper_id,q.subject_id,q.unit_id,q.topic_id,q.stimulus_group_id,q.stimulus_group_order,
 q.source_type,q.source_year,
 coalesce(v.default_marks,2) base_marks,coalesce(v.default_negative_marks,0) base_negative
 from public.questions q join public.papers p on p.id=q.paper_id and p.stage_id=stid
 join public.question_answer_keys k on k.question_id=q.id
 join public.question_versions v on v.id=k.current_version_id and v.question_id=q.id
 join public.question_version_answer_keys ak on ak.question_version_id=v.id
 where q.exam_id=eid and q.status='approved' and v.question_type='single_choice' and public.student_context_allowed(eid,q.paper_id,q.subject_id)
 and (cardinality(paper_ids)=0 or q.paper_id=any(paper_ids))
 and (cardinality(subject_ids)=0 or q.subject_id=any(subject_ids))
 and (cardinality(unit_ids)=0 or q.unit_id=any(unit_ids))
 and (cardinality(topic_ids)=0 or q.topic_id=any(topic_ids))
 and (lang is null or q.language_code=lang) and (not (cfg ? 'languages') or cfg->'languages' ? q.language_code) and (q.unit_id is null or exists(select 1 from public.units u where u.id=q.unit_id and u.is_active)) and (q.topic_id is null or exists(select 1 from public.topics tp where tp.id=q.topic_id and tp.is_active))
 and (diff='mixed' or q.difficulty::text=diff)
 and not private.assessment_question_reserved(q.id)
 and coalesce(marks_override,v.default_marks)>0 and coalesce(neg_override,v.default_negative_marks)>=0 and coalesce(neg_override,v.default_negative_marks)<=coalesce(marks_override,v.default_marks)
 and (src<>'expected' or q.source_type='admin_created')
 and (src<>'pyq' or (q.source_type='previous_year' and (cardinality(years)=0 or q.source_year=any(years))) or exists(
 select 1 from public.test_questions tq join public.tests t on t.id=tq.test_id where tq.question_id=q.id and t.exam_id=eid and t.pyq_year is not null and t.status='published' and (cardinality(years)=0 or t.pyq_year=any(years))))
 ), hist as materialized (
 select tq.question_id,count(*) filter(where sr.response is not null and sr.response not in ('null'::jsonb,'""'::jsonb)) answered,
 (array_agg(sr.is_correct order by a.submitted_at desc nulls last,a.id desc) filter(where sr.is_correct is not null))[1] last_correct,
 avg(sr.time_spent_seconds) filter(where sr.time_spent_seconds>0) avg_seconds
 from public.test_attempts a join public.student_responses sr on sr.attempt_id=a.id join public.test_questions tq on tq.id=sr.test_question_id join base b on b.id=tq.question_id
 where a.student_id=actor and public.student_result_released(a.id,true) group by tq.question_id
 ), stats as (
 select b.*,coalesce(h.answered,0) answered,h.last_correct,h.avg_seconds,
 exists(select 1 from public.bookmarks bm where bm.student_id=actor and bm.question_id=b.id) bookmarked,
 avg(case when h.last_correct then 1.0 when h.last_correct=false then 0.0 else null end) over(partition by b.subject_id,coalesce(b.topic_id,b.unit_id,b.id)) topic_accuracy
 from base b left join hist h on h.question_id=b.id
 ), ranked as (
 select s.*,case when mode='smart_quiz' then
 case when s.last_correct=false then 0 when s.topic_accuracy<0.6 then 1 when s.avg_seconds>90 then 2 when s.answered=0 then 3 when s.bookmarked then 4 else 5 end
 else case when s.answered=0 then 0 else 1 end end priority,
 case src when 'unattempted' then s.answered=0 when 'incorrect' then s.last_correct=false when 'bookmarked' then s.bookmarked else true end source_match
 from stats s
 ), eligible as (
 -- Expand history/bookmark groups only within the strict academic, difficulty, language, and provenance pool.
 select r.id,r.priority from ranked r where r.source_match or (r.stimulus_group_id is not null and exists(select 1 from ranked a where a.source_match and a.stimulus_group_id=r.stimulus_group_id and a.paper_id=r.paper_id and a.subject_id=r.subject_id))
 )
 select public.pick_complete_question_groups(array_agg(id order by priority,random()),target) into chosen from eligible;
 v_count:=coalesce(cardinality(chosen),0);
 if v_count=0 then raise exception 'No complete eligible question groups match these filters';end if;
 -- Recheck selected questions under row locks; no stale or partially selected bank versions.
 perform 1 from public.questions q where q.id=any(chosen) order by q.id for share;
 perform 1 from public.question_answer_keys k where k.question_id=any(chosen) order by k.question_id for share;
 if exists(select 1 from public.questions q where q.id=any(chosen) and (q.status<>'approved' or private.assessment_question_reserved(q.id) or not public.student_context_allowed(eid,q.paper_id,q.subject_id))) then raise exception 'Question availability changed; retry';end if;
 select case when count(distinct q.paper_id)=1 then (array_agg(distinct q.paper_id))[1] else null end,
 case when count(distinct q.subject_id)=1 then (array_agg(distinct q.subject_id))[1] else null end
 into actual_paper,actual_subject from public.questions q where q.id=any(chosen);
 if actual_paper is null then actual_subject:=null;end if;
 title:=case mode when 'quick_practice' then 'Quick Practice' when 'smart_quiz' then 'Smart Quiz' else 'Build Your Test' end;
 normalized:=jsonb_build_object('request',p_request,'mode',mode,'stage_id',stid,'requested_count',target,'actual_count',v_count,'timing',timing,'duration_seconds',duration,'defaults',defaults,'rule_id',rule.id);
 insert into public.tests(exam_id,paper_id,subject_id,title,mode,creation_type,status,duration_seconds,total_marks,created_by,published_at,shuffle_questions,shuffle_options,show_solutions,max_attempts,mode_default_rule_id,assessment_request_id,assessment_config)
 values(eid,actual_paper,actual_subject,title,'practice','generated','published',duration,0,actor,now(),false,false,solutions,attempts,rule.id,req,normalized) returning id into tid;
 insert into public.test_questions(test_id,question_id,question_version_id,section_title,position,marks,negative_marks,is_compulsory)
 select tid,c.id,k.current_version_id,p.name,c.ord,coalesce(marks_override,v.default_marks),coalesce(neg_override,v.default_negative_marks),false
 from unnest(chosen) with ordinality c(id,ord) join public.questions q on q.id=c.id join public.papers p on p.id=q.paper_id join public.question_answer_keys k on k.question_id=q.id join public.question_versions v on v.id=k.current_version_id
 order by c.ord;
 insert into public.test_question_answer_keys(test_question_id,answer_key,evaluation_rules)
 select tq.id,ak.answer_key,ak.evaluation_rules from public.test_questions tq join public.question_version_answer_keys ak on ak.question_version_id=tq.question_version_id where tq.test_id=tid;
 if (select count(*) from public.test_questions tq join public.test_question_answer_keys ak on ak.test_question_id=tq.id where tq.test_id=tid)<>v_count then raise exception 'Incomplete assessment snapshot';end if;
 select sum(tq.marks) into total from public.test_questions tq where tq.test_id=tid;
 update public.tests set total_marks=total where id=tid;
 insert into public.test_attempts(test_id,student_id,attempt_number,status,expires_at,max_score) values(tid,actor,1,'in_progress',case when timing='untimed' then null else now()+make_interval(secs=>duration) end,total) returning id into aid;
 insert into public.student_responses(attempt_id,test_question_id,display_position) select aid,tq.id,tq.position from public.test_questions tq where tq.test_id=tid;
 return jsonb_build_object('test_id',tid,'attempt_id',aid,'question_count',v_count,'requested_count',target,'duration_seconds',duration,'total_marks',total,'rule_id',rule.id,'shortfall',target-v_count,'timing_mode',timing);
end $function$
;

CREATE OR REPLACE FUNCTION public.student_begin_attempt(p_attempt_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_student uuid := auth.uid();
  v_attempt public.test_attempts%rowtype;
  v_test public.tests%rowtype;
  v_expiry timestamptz;
  v_now timestamptz;
begin
  if v_student is null then raise exception 'Authentication required' using errcode='28000'; end if;

  select * into v_attempt
  from public.test_attempts
  where id=p_attempt_id and student_id=v_student
  for update;

  if not found then raise exception 'Attempt not found'; end if;
  if v_attempt.status <> 'in_progress' then raise exception 'Attempt is not active'; end if;

  select * into v_test from public.tests where id=v_attempt.test_id;
  if not found then raise exception 'Test not found'; end if;

  if v_test.mode='live' then
    if v_test.status <> 'published'
       or (v_test.starts_at is not null and v_test.starts_at > clock_timestamp())
       or (v_test.ends_at is not null and v_test.ends_at <= clock_timestamp()) then
      raise exception 'This live test is outside its scheduled window';
    end if;
  end if;

  if v_test.status<>'published' then raise exception 'Test unavailable';end if;
  if v_attempt.timer_started_at is not null and v_test.duration_seconds>0 and (v_attempt.expires_at is null or v_attempt.expires_at<=clock_timestamp()) then raise exception 'Attempt time has expired';end if;
  if v_attempt.timer_started_at is null then
    v_now:=clock_timestamp();
    v_expiry := case when v_test.duration_seconds=0 then null else v_now + make_interval(secs => v_test.duration_seconds) end;
    if v_test.mode='live' and v_test.ends_at is not null then
      v_expiry := least(v_expiry,v_test.ends_at);
    end if;
    update public.test_attempts
    set timer_started_at=v_now,
        started_at=v_now,
        expires_at=v_expiry
    where id=p_attempt_id and student_id=v_student
    returning * into v_attempt;
  end if;

  return jsonb_build_object(
    'attempt_id',v_attempt.id,
    'started_at',v_attempt.timer_started_at,
    'expires_at',v_attempt.expires_at,
    'remaining_seconds',case when v_test.duration_seconds=0 then null else greatest(0,extract(epoch from (v_attempt.expires_at-clock_timestamp()))::integer) end
  );
end;
$function$
;

CREATE OR REPLACE FUNCTION public.student_save_practice_response(p_attempt_id uuid, p_test_question_id uuid, p_response jsonb, p_marked_for_review boolean DEFAULT false)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare actor uuid:=auth.uid(); a public.test_attempts%rowtype; t public.tests%rowtype; v public.question_versions%rowtype; response_value jsonb:=p_response;
begin
 if actor is null then raise exception 'Authentication required' using errcode='28000';end if;
 select * into a from public.test_attempts where id=p_attempt_id and student_id=actor for update;
 if not found or a.status<>'in_progress' or a.timer_started_at is null or (a.expires_at is not null and a.expires_at<=clock_timestamp()) then raise exception 'Attempt not started or expired';end if;
 select * into t from public.tests where id=a.test_id;
 if t.status<>'published' or (a.expires_at is null and t.duration_seconds<>0) then raise exception 'Attempt not started or expired';end if;
 if t.mode='live' and (t.status<>'published' or t.starts_at is null or t.starts_at>clock_timestamp() or t.ends_at is null or t.ends_at<=clock_timestamp()) then raise exception 'Live test outside its window';end if;
 select vv.* into v from public.test_questions tq join public.question_versions vv on vv.id=tq.question_version_id where tq.id=p_test_question_id and tq.test_id=a.test_id;
 if not found then raise exception 'Question not assigned to this attempt';end if;
 if not private.exam_rule_question_open(a.id,p_test_question_id,clock_timestamp()) then raise exception 'This paper or section is not currently open';end if;
 if response_value in ('null'::jsonb,'""'::jsonb,'[]'::jsonb) then response_value:=null;end if;
 if response_value is not null then
  if pg_column_size(response_value)>8192 then raise exception 'Response is too large';end if;
  if v.question_type='single_choice' and (jsonb_typeof(response_value)<>'string' or not exists(select 1 from jsonb_array_elements(v.options) o where o->>'id'=response_value#>>'{}')) then raise exception 'Invalid option for this question';end if;
  if v.question_type='multiple_choice' then
   if jsonb_typeof(response_value)<>'array' then raise exception 'Invalid multiple-choice response';end if;
   if exists(select 1 from jsonb_array_elements(response_value) x where jsonb_typeof(x)<>'string' or not exists(select 1 from jsonb_array_elements(v.options)o where o->>'id'=x#>>'{}')) or (select count(distinct x) from jsonb_array_elements(response_value)x)<>jsonb_array_length(response_value) then raise exception 'Invalid multiple-choice options';end if;
  end if;
 end if;
 update public.student_responses set response=response_value,is_marked_for_review=coalesce(p_marked_for_review,false),is_visited=true,last_saved_at=clock_timestamp()
 where attempt_id=p_attempt_id and test_question_id=p_test_question_id;
 if not found then raise exception 'Response not found';end if;
end $function$
;

CREATE OR REPLACE FUNCTION public.can_read_question_image_snapshot(p_path text)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare actor uuid:=auth.uid(); ref jsonb;
begin
 if actor is null then return false;end if;
 if public.is_mockmaster_admin() then return true;end if;
 if p_path is null or length(p_path)>1024 then return false;end if;
 ref:=jsonb_build_object('assets',jsonb_build_array(jsonb_build_object('storage_bucket','Question Image','storage_path',p_path)));
 return exists(select 1 from public.test_attempts a join public.tests t on t.id=a.test_id
 join public.test_questions tq on tq.test_id=t.id join public.question_versions v on v.id=tq.question_version_id
 where a.student_id=actor and (
 ((v.prompt @> ref or v.stimulus @> ref or v.options @> jsonb_build_array(ref)) and
 ((a.status='in_progress' and a.timer_started_at is not null and a.timer_started_at<=clock_timestamp() and (a.expires_at>clock_timestamp() or (a.expires_at is null and t.duration_seconds=0))
 and private.exam_rule_question_open(a.id,tq.id,clock_timestamp())
 and (t.mode<>'live' or (t.status='published' and t.starts_at<=now() and t.ends_at>now())))
 or public.student_result_released(a.id,false)))
 or (v.explanation @> ref and public.student_result_released(a.id,true))
 ));
end $function$
;

CREATE OR REPLACE FUNCTION private.exam_rule_clock(p_attempt_id uuid, p_at timestamp with time zone)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 select jsonb_build_object('timing_mode',case when t.duration_seconds=0 then 'untimed' else coalesce(r.rule_config->>'timing_mode','combined') end,
 'server_time',p_at,'timer_started_at',a.timer_started_at,'expires_at',a.expires_at,
 'active_key',w.x->>'key','window_ends_at',case when w.x is not null then least(a.expires_at,a.timer_started_at+make_interval(secs=>(w.x->>'offset_seconds')::integer+(w.x->>'seconds')::integer)) else a.expires_at end,
 'remaining_seconds',case when t.duration_seconds=0 then null else greatest(0,extract(epoch from (a.expires_at-p_at))::integer) end,
 'window_remaining_seconds',case when w.x is not null then greatest(0,extract(epoch from (least(a.expires_at,a.timer_started_at+make_interval(secs=>(w.x->>'offset_seconds')::integer+(w.x->>'seconds')::integer))-p_at))::integer) else null end,
 'windows',coalesce(r.rule_config->'windows','[]'::jsonb))
 from public.test_attempts a join public.tests t on t.id=a.test_id left join public.exam_rule_versions r on r.id=t.exam_rule_version_id
 left join lateral(select x from jsonb_array_elements(coalesce(r.rule_config->'windows','[]'::jsonb)) x
 where a.timer_started_at is not null and p_at>=a.timer_started_at+make_interval(secs=>(x->>'offset_seconds')::integer)
 and p_at<a.timer_started_at+make_interval(secs=>(x->>'offset_seconds')::integer+(x->>'seconds')::integer) limit 1) w on true
 where a.id=p_attempt_id
$function$
;

CREATE OR REPLACE FUNCTION public.student_record_attempt_timing(p_attempt_id uuid, p_segments jsonb)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
 a public.test_attempts%rowtype;
 x record;
 first_ms bigint;
 last_ms bigint;
 lo bigint;
 hi bigint;
 inserted integer:=0;
 affected integer;
begin
 if auth.uid() is null then raise exception 'Authentication required'; end if;
 if jsonb_typeof(p_segments) is distinct from 'array' or jsonb_array_length(p_segments)>100 then raise exception 'Invalid timing batch'; end if;
 select * into a from public.test_attempts where id=p_attempt_id and student_id=auth.uid() for update;
 if not found then raise exception 'Attempt not found'; end if;
 if a.status<>'in_progress' or a.timer_started_at is null or (a.expires_at is null and not exists(select 1 from public.tests t where t.id=a.test_id and t.duration_seconds=0)) then return 0; end if;
 first_ms:=floor(extract(epoch from coalesce(nullif(to_jsonb(a)->>'timer_started_at','')::timestamptz,a.started_at))*1000)::bigint;
 last_ms:=floor(extract(epoch from least(clock_timestamp(),coalesce(a.expires_at,clock_timestamp())))*1000)::bigint;
 for x in select * from jsonb_to_recordset(p_segments) as v(segment_id uuid,test_question_id uuid,started_ms bigint,ended_ms bigint) order by started_ms loop
   if x.segment_id is null or x.test_question_id is null or x.started_ms is null or x.ended_ms is null then continue; end if;
   if x.ended_ms<=x.started_ms or x.ended_ms-x.started_ms>60000 then continue; end if;
   if not exists(select 1 from public.student_responses sr join public.test_questions tq on tq.id=sr.test_question_id where sr.attempt_id=a.id and tq.id=x.test_question_id and tq.test_id=a.test_id) then continue; end if;
   lo:=greatest(first_ms,x.started_ms); hi:=least(last_ms,x.ended_ms);
   if hi<=lo then continue; end if;
   -- Serialize by attempt and reject overlapping visits (including another open tab).
   if exists(select 1 from public.attempt_question_time_segments s where s.attempt_id=a.id and s.started_ms<hi and s.ended_ms>lo) then continue; end if;
   insert into public.attempt_question_time_segments(attempt_id,segment_id,test_question_id,started_ms,ended_ms)
   values(a.id,x.segment_id,x.test_question_id,lo,hi) on conflict do nothing;
   get diagnostics affected=row_count; inserted:=inserted+affected;
 end loop;
 return inserted;
end;
$function$
;

CREATE OR REPLACE FUNCTION public.student_reattempt_test(p_attempt_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
 declare
 v_student uuid := auth.uid();
 v_attempt public.test_attempts%rowtype;
 v_source public.tests%rowtype;
 v_root_test uuid;
 v_new_test uuid;
 v_new_attempt uuid;
 v_number integer;
 v_question_count integer;
 v_key_count integer;
 root_row public.tests%rowtype; used_count integer;
 begin
 if v_student is null then
 raise exception 'Authentication required' using errcode='28000';
 end if;

 select * into v_attempt
 from public.test_attempts
 where id = p_attempt_id and student_id = v_student;

 if not found or v_attempt.status not in ('submitted','auto_submitted') then
 raise exception 'Only a completed attempt can be reattempted';
 end if;

 select * into v_source
 from public.tests
 where id = v_attempt.test_id;

 if not found then
 raise exception 'Original test not found';
 end if;

 v_root_test := coalesce(v_source.source_reattempt_test_id, v_source.source_live_test_id, v_source.id);
 if not public.student_result_released(v_attempt.id,false) then raise exception 'Result is not released';end if;
 if not public.student_context_allowed(v_source.exam_id,v_source.paper_id,v_source.subject_id) and v_source.exam_id is not null then raise exception 'Test unavailable for your exam profile';end if;
 if v_source.test_category='full_length' then return public.student_start_full_length_test(v_source.id);end if;
 if v_source.pyq_year is not null then return public.student_start_fixed_pyq(v_source.id);end if;
 select * into root_row from public.tests where id=v_root_test;
 if root_row.test_category='full_length' then return public.student_start_full_length_test(root_row.id);end if;
 if root_row.pyq_year is not null then return public.student_start_fixed_pyq(root_row.id);end if;
 if root_row.mode='live' then
 if root_row.ends_at is null or root_row.ends_at>now() or root_row.result_visibility='manual' then raise exception 'Live test is not released for practice';end if;
 return public.student_start_completed_live_test(root_row.id);
 end if;
 if root_row.status<>'published' then raise exception 'Test unavailable';end if;
 if exists(select 1 from public.test_questions tq join public.questions q on q.id=tq.question_id where tq.test_id=v_source.id and (private.assessment_question_reserved(q.id) or not public.student_context_allowed(q.exam_id,q.paper_id,q.subject_id))) then raise exception 'Questions unavailable for reattempt';end if;
 perform pg_advisory_xact_lock(hashtextextended(v_student::text||':reattempt:'||v_root_test::text,0));
 select a.id,a.test_id into v_new_attempt,v_new_test from public.test_attempts a join public.tests t on t.id=a.test_id where a.student_id=v_student and t.source_reattempt_test_id=v_root_test and a.status='in_progress' and (a.timer_started_at is null or a.expires_at>clock_timestamp() or (a.expires_at is null and t.duration_seconds=0)) order by a.created_at desc limit 1;
 if found then return jsonb_build_object('test_id',v_new_test,'attempt_id',v_new_attempt,'duration_seconds',v_source.duration_seconds,'question_count',(select count(*) from public.test_questions where test_id=v_new_test),'resumed',true);end if;
 if root_row.max_attempts is not null then
 select count(*) into used_count from public.test_attempts a join public.tests t on t.id=a.test_id where a.student_id=v_student and (t.id=v_root_test or t.source_reattempt_test_id=v_root_test);
 if used_count>=root_row.max_attempts then raise exception 'Attempt limit reached';end if;
 end if;

 select count(*) into v_question_count
 from public.test_questions
 where test_id = v_source.id;

 select count(*) into v_key_count
 from public.test_questions tq
 join public.test_question_answer_keys ak on ak.test_question_id = tq.id
 where tq.test_id = v_source.id;

 if v_question_count = 0 then
 raise exception 'The original test has no questions';
 end if;
 if v_key_count <> v_question_count then
 raise exception 'The original test is missing answer keys and cannot be reattempted';
 end if;

 -- Every reattempt gets its own immutable test instance. This avoids changing
 -- the order or question rows used by earlier attempts and their analysis.
 insert into public.tests(
 exam_id, paper_id, subject_id, title, description, mode, creation_type,
 status, duration_seconds, total_marks, instructions, result_visibility,
 max_attempts, shuffle_questions, shuffle_options, show_solutions,
 created_by, published_at, source_live_test_id, source_reattempt_test_id,assessment_config,mode_default_rule_id
 )
 values(
 v_source.exam_id, v_source.paper_id, v_source.subject_id,
 v_source.title,
 coalesce(v_source.description, 'Independent randomized reattempt'),
 'practice', 'generated', 'published',
 v_source.duration_seconds, v_source.total_marks, v_source.instructions,
 'after_submission', root_row.max_attempts, false, v_source.shuffle_options, (v_source.show_solutions and root_row.show_solutions),
 v_student, now(),
 coalesce(v_source.source_live_test_id, case when v_source.mode = 'live' then v_source.id else null end),
 v_root_test,v_source.assessment_config,v_source.mode_default_rule_id
 )
 returning id into v_new_test;

 insert into public.test_questions(
 test_id, question_id, question_version_id, section_title, position,
 marks, negative_marks, is_compulsory
 )
 select
 v_new_test, question_id, question_version_id, section_title,
 position,
 marks, negative_marks, is_compulsory
 from public.test_questions
 where test_id = v_source.id;

 insert into public.test_question_answer_keys(test_question_id, answer_key, evaluation_rules)
 select new_tq.id, old_key.answer_key, old_key.evaluation_rules
 from public.test_questions old_tq
 join public.test_question_answer_keys old_key on old_key.test_question_id = old_tq.id
 join public.test_questions new_tq
 on new_tq.test_id = v_new_test
 and new_tq.question_id = old_tq.question_id
 where old_tq.test_id = v_source.id;

 select coalesce(max(a.attempt_number), 0) + 1 into v_number
 from public.test_attempts a
 join public.tests t on t.id = a.test_id
 where a.student_id = v_student
 and (
 t.id = v_root_test
 or t.source_reattempt_test_id = v_root_test
 or t.source_live_test_id = v_root_test
 );

 insert into public.test_attempts(
 test_id, student_id, attempt_number, status, expires_at, max_score
 )
 values(
 v_new_test, v_student, v_number, 'in_progress',
 case when v_source.duration_seconds=0 then null else now() + make_interval(secs => v_source.duration_seconds) end,
 v_source.total_marks
 )
 returning id into v_new_attempt;

 insert into public.student_responses(attempt_id, test_question_id)
 select v_new_attempt, id
 from public.test_questions
 where test_id = v_new_test;

 return jsonb_build_object(
 'test_id', v_new_test,
 'attempt_id', v_new_attempt,
 'duration_seconds', v_source.duration_seconds,
 'attempt_number', v_number,
 'question_count', v_question_count,
 'shuffled', false
 );
 end;
 $function$
;
