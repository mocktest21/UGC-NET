
-- One fixed-paper start path for PYQ, full-length and scheduled live tests.
create function private.start_fixed_assessment(p_test_id uuid,p_kind text,p_section_aware boolean)
returns jsonb language plpgsql set search_path='' as $$
declare actor uuid:=auth.uid(); t public.tests%rowtype; aid uuid; n integer; attempt_no integer; cap integer; deadline timestamptz; shuffle boolean; seconds integer;
begin
 if actor is null then raise exception 'Authentication required' using errcode='28000';end if;
 select * into t from public.tests where id=p_test_id and status='published' and creation_type='admin' for share;
 if not found or (p_kind='live' and t.mode<>'live') or (p_kind='pyq' and (t.mode<>'practice' or t.pyq_year is null)) or (p_kind='full_length' and (t.mode<>'practice' or t.test_category<>'full_length')) then raise exception 'Published assessment unavailable';end if;
 if not public.student_context_allowed(t.exam_id,t.paper_id,t.subject_id) then raise exception 'Published mock unavailable for your examination profile';end if;
 if exists(select 1 from public.test_questions tq join public.questions q on q.id=tq.question_id where tq.test_id=t.id and not public.student_context_allowed(q.exam_id,q.paper_id,q.subject_id)) then raise exception 'One or more papers are unavailable for your examination profile';end if;
 if p_kind='live' and (t.starts_at is null or t.ends_at is null or t.starts_at>clock_timestamp() or t.ends_at<=clock_timestamp()) then raise exception 'This test is outside its scheduled window';end if;
 if not p_section_aware and exists(select 1 from public.exam_rule_versions r where r.id=t.exam_rule_version_id and r.rule_config->>'timing_mode'<>'combined') then raise exception 'This mock requires the section-aware client';end if;
 if p_kind='full_length' and not public.full_length_snapshot_ready(t.id) then raise exception 'This mock is not ready';end if;
 perform pg_advisory_xact_lock(hashtextextended(actor::text||':fixed-assessment:'||t.id::text,0));
 select count(*) into n from public.test_questions where test_id=t.id;
 if n not between 1 and 300 or exists(select 1 from public.test_questions tq where tq.test_id=t.id and not exists(select 1 from public.test_question_answer_keys k where k.test_question_id=tq.id)) then raise exception 'Assessment snapshot incomplete';end if;
 if p_kind<>'live' and exists(select 1 from public.test_questions tq where tq.test_id=t.id and private.assessment_question_reserved(tq.question_id)) then raise exception 'Questions currently reserved by a live test';end if;
 seconds:=case when p_kind='live' then greatest(1,least(t.duration_seconds,extract(epoch from (t.ends_at-clock_timestamp()))::integer)) else t.duration_seconds end;
 select id into aid from public.test_attempts where test_id=t.id and student_id=actor and status='in_progress' and (timer_started_at is null or expires_at>clock_timestamp()) order by attempt_number desc limit 1;
 if found then return jsonb_build_object('test_id',t.id,'attempt_id',aid,'duration_seconds',seconds,'question_count',n,'resumed',true);end if;
 select coalesce(max(attempt_number),0)+1 into attempt_no from public.test_attempts where test_id=t.id and student_id=actor;
 cap:=case when p_kind='live' then 1 else t.max_attempts end;
 if cap is not null and attempt_no>cap then raise exception 'Attempt limit reached';end if;
 deadline:=case when p_kind='live' then least(clock_timestamp()+make_interval(secs=>seconds),t.ends_at) else clock_timestamp()+make_interval(secs=>seconds) end;
 insert into public.test_attempts(test_id,student_id,attempt_number,status,expires_at,max_score)
 values(t.id,actor,attempt_no,'in_progress',deadline,t.total_marks) returning id into aid;
 shuffle:=p_kind='full_length' and coalesce((t.full_length_pattern->>'shuffle_groups')::boolean,false);
 if shuffle then
  insert into public.student_responses(attempt_id,test_question_id,display_position)
  with items as (
   select tq.id,tq.position,tq.section_title,coalesce(q.stimulus_group_id,'single:'||q.id::text) group_key,coalesce(q.stimulus_group_order,1) group_order,
   min(tq.position) over(partition by tq.section_title) section_order from public.test_questions tq join public.questions q on q.id=tq.question_id where tq.test_id=t.id
  ), groups as materialized (select section_title,section_order,group_key,random() shuffle_order from items group by section_title,section_order,group_key)
  select aid,i.id,row_number() over(order by i.section_order,g.shuffle_order,i.group_order,i.position)::integer from items i join groups g on g.section_title=i.section_title and g.group_key=i.group_key;
 else
  insert into public.student_responses(attempt_id,test_question_id,display_position) select aid,id,position from public.test_questions where test_id=t.id order by position;
 end if;
 return jsonb_build_object('test_id',t.id,'attempt_id',aid,'duration_seconds',seconds,'question_count',n);
end $$;
revoke all on function private.start_fixed_assessment(uuid,text,boolean) from public,anon,authenticated;
create or replace function public.student_start_fixed_pyq(p_test_id uuid) returns jsonb language sql security definer set search_path='' as $$
 select private.start_fixed_assessment(p_test_id,'pyq',false)
$$;
create or replace function public.student_start_full_length_test(p_test_id uuid) returns jsonb language sql security definer set search_path='' as $$
 select private.start_fixed_assessment(p_test_id,'full_length',false)
$$;
create or replace function public.student_start_rule_full_length_test(p_test_id uuid) returns jsonb language sql security definer set search_path='' as $$
 select private.start_fixed_assessment(p_test_id,'full_length',true)
$$;
create or replace function public.student_start_live_test(p_test_id uuid) returns jsonb language sql security definer set search_path='' as $$
 select private.start_fixed_assessment(p_test_id,'live',false)
$$;
revoke all on function public.student_start_fixed_pyq(uuid),public.student_start_full_length_test(uuid),public.student_start_rule_full_length_test(uuid),public.student_start_live_test(uuid) from public,anon;
grant execute on function public.student_start_fixed_pyq(uuid),public.student_start_full_length_test(uuid),public.student_start_rule_full_length_test(uuid),public.student_start_live_test(uuid) to authenticated;

-- Analytics-focused generation uses exactly the same approved question pool.
create or replace function public.student_start_analytics_focused_practice(p_paper_code text,p_unit_id uuid default null,p_difficulty text default null,p_question_count integer default 50,p_duration_seconds integer default 3000)
returns jsonb language plpgsql security definer set search_path='' as $$
declare stid uuid;eid uuid;pid uuid;
begin
 if auth.uid() is null then raise exception 'Authentication required' using errcode='28000';end if;
 if (p_unit_id is null and coalesce(lower(p_difficulty),'') not in ('easy','moderate','hard')) or (p_unit_id is not null and p_difficulty is not null) then raise exception 'Select either one unit or one difficulty level';end if;
 stid:=private.resolve_assessment_stage();select exam_id into eid from public.exam_stages where id=stid;
 select id into pid from public.papers where stage_id=stid and lower(code)=lower(p_paper_code) and is_active;
 if pid is null then raise exception 'Selected paper unavailable';end if;
 return public.student_start_assessment(jsonb_build_object('request_id',gen_random_uuid(),'mode','custom_test','exam_id',eid,'stage_id',stid,'paper_ids',jsonb_build_array(pid),'unit_ids',case when p_unit_id is null then '[]'::jsonb else jsonb_build_array(p_unit_id) end,'difficulty',coalesce(lower(p_difficulty),'mixed'),'question_count',p_question_count,'duration_seconds',p_duration_seconds));
end $$;
create or replace function public.student_start_preparation_drill(p_paper_code text,p_unit_id uuid default null,p_difficulty text default null,p_unattempted boolean default false)
returns jsonb language plpgsql security definer set search_path='' as $$
declare stid uuid;eid uuid;pid uuid;
begin
 if auth.uid() is null then raise exception 'Authentication required' using errcode='28000';end if;
 if (p_unit_id is null and coalesce(lower(p_difficulty),'') not in ('easy','moderate','hard')) or (p_unit_id is not null and p_difficulty is not null) then raise exception 'Select one unit or difficulty';end if;
 stid:=private.resolve_assessment_stage();select exam_id into eid from public.exam_stages where id=stid;
 select id into pid from public.papers where stage_id=stid and lower(code)=lower(p_paper_code) and is_active;
 if pid is null then raise exception 'Selected paper unavailable';end if;
 return public.student_start_assessment(jsonb_build_object('request_id',gen_random_uuid(),'mode','custom_test','exam_id',eid,'stage_id',stid,'paper_ids',jsonb_build_array(pid),'unit_ids',case when p_unit_id is null then '[]'::jsonb else jsonb_build_array(p_unit_id) end,'difficulty',coalesce(lower(p_difficulty),'mixed'),'question_count',50,'source',case when p_unattempted then 'unattempted' else 'all' end));
end $$;
revoke all on function public.student_start_analytics_focused_practice(text,uuid,text,integer,integer),public.student_start_preparation_drill(text,uuid,text,boolean) from public,anon;
grant execute on function public.student_start_analytics_focused_practice(text,uuid,text,integer,integer),public.student_start_preparation_drill(text,uuid,text,boolean) to authenticated;

CREATE OR REPLACE FUNCTION public.student_start_assessment(p_request jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare actor uuid:=auth.uid(); req uuid; mode text; eid uuid; stid uuid; rule public.exam_rule_versions%rowtype; cfg jsonb:='{}'; defaults jsonb:='{}';
 paper_ids uuid[]; subject_ids uuid[]; unit_ids uuid[]; topic_ids uuid[]; years integer[];
 lang text; diff text; src text; target integer; duration integer; marks_override numeric; neg_override numeric; chosen uuid[]; v_count integer; total numeric; tid uuid; aid uuid; prior public.tests%rowtype; prior_aid uuid; normalized jsonb; n integer; solutions boolean; attempts integer; actual_paper uuid; actual_subject uuid; title text;
begin
 if actor is null then raise exception 'Authentication required' using errcode='28000';end if;
 if jsonb_typeof(p_request) is distinct from 'object' or pg_column_size(p_request)>50000 then raise exception 'Invalid assessment request';end if;
 if exists(select 1 from jsonb_object_keys(p_request) k where k not in ('request_id','mode','exam_id','stage_id','rule_id','paper_ids','subject_ids','unit_ids','topic_ids','years','language','difficulty','source','question_count','duration_seconds')) then raise exception 'Unsupported assessment field';end if;
 req:=(p_request->>'request_id')::uuid;mode:=p_request->>'mode';eid:=(p_request->>'exam_id')::uuid;stid:=(p_request->>'stage_id')::uuid;
 if req is null or mode is null or mode not in ('quick_practice','smart_quiz','custom_test') or eid is null or stid is null then raise exception 'Select assessment mode, exam, stage and request ID';end if;
 if not public.student_context_allowed(eid,null,null) or not exists(select 1 from public.exam_stages s where s.id=stid and s.exam_id=eid) then raise exception 'Exam or stage unavailable for your profile';end if;
 perform pg_advisory_xact_lock(hashtextextended(actor::text||':assessment:'||req::text,0));
 select * into prior from public.tests where created_by=actor and assessment_request_id=req;
 if found then
  if prior.assessment_config->'request' is distinct from p_request then raise exception 'Request ID already used with different settings';end if;
  select a.id into prior_aid from public.test_attempts a where a.test_id=prior.id and a.student_id=actor order by a.attempt_number limit 1;
  return jsonb_build_object('test_id',prior.id,'attempt_id',prior_aid,'question_count',(select count(*) from public.test_questions where test_id=prior.id),'duration_seconds',prior.duration_seconds,'replayed',true);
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
 duration:=coalesce((p_request->>'duration_seconds')::integer,(defaults->>'duration_minutes')::integer*60,target*60);
 if target not between 1 and 300 or duration not between 60 and 21600 then raise exception 'Use 1–300 questions and a timed duration of 1–360 minutes';end if;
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
 normalized:=jsonb_build_object('request',p_request,'mode',mode,'stage_id',stid,'requested_count',target,'actual_count',v_count,'duration_seconds',duration,'defaults',defaults,'rule_id',rule.id);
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
 insert into public.test_attempts(test_id,student_id,attempt_number,status,expires_at,max_score) values(tid,actor,1,'in_progress',now()+make_interval(secs=>duration),total) returning id into aid;
 insert into public.student_responses(attempt_id,test_question_id,display_position) select aid,tq.id,tq.position from public.test_questions tq where tq.test_id=tid;
 return jsonb_build_object('test_id',tid,'attempt_id',aid,'question_count',v_count,'requested_count',target,'duration_seconds',duration,'total_marks',total,'rule_id',rule.id,'shortfall',target-v_count);
end $function$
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
 select a.id,a.test_id into v_new_attempt,v_new_test from public.test_attempts a join public.tests t on t.id=a.test_id where a.student_id=v_student and t.source_reattempt_test_id=v_root_test and a.status='in_progress' and (a.timer_started_at is null or a.expires_at>clock_timestamp()) order by a.created_at desc limit 1;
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
 created_by, published_at, source_live_test_id, source_reattempt_test_id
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
 v_root_test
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
 now() + make_interval(secs => v_source.duration_seconds),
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

CREATE OR REPLACE FUNCTION public.student_start_completed_live_test(p_source_live_test_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
 declare
 v_student uuid := auth.uid();
 v_source public.tests%rowtype;
 v_test_id uuid;
 v_attempt_id uuid;
 v_question_count integer;
 v_key_count integer;
 begin
 if v_student is null then
 raise exception 'Authentication required' using errcode='28000';
 end if;

 select * into v_source
 from public.tests
 where id=p_source_live_test_id
 and mode='live'
 and status='published'
 and ends_at is not null
 and ends_at<=now()
 for share;

 if not found then
 raise exception 'This live test is not completed or is no longer available';
 end if;

 if not public.student_context_allowed(v_source.exam_id,v_source.paper_id,v_source.subject_id) or v_source.result_visibility='manual' then
 raise exception 'This test is not available for your exam profile';
 end if;

 if exists(select 1 from public.test_questions tq join public.questions q on q.id=tq.question_id where tq.test_id=v_source.id and (private.assessment_question_reserved(q.id) or not public.student_context_allowed(q.exam_id,q.paper_id,q.subject_id))) then raise exception 'Questions unavailable for practice';end if;
 perform pg_advisory_xact_lock(hashtextextended(v_student::text||':live-practice:'||v_source.id::text,0));
 select a.id,a.test_id into v_attempt_id,v_test_id from public.test_attempts a join public.tests t on t.id=a.test_id where a.student_id=v_student and t.source_live_test_id=v_source.id and t.mode='practice' and a.status='in_progress' and (a.timer_started_at is null or a.expires_at>clock_timestamp()) order by a.created_at desc limit 1;
 if found then return jsonb_build_object('test_id',v_test_id,'attempt_id',v_attempt_id,'question_count',(select count(*) from public.test_questions where test_id=v_test_id),'duration_seconds',v_source.duration_seconds,'resumed',true);end if;
 select count(*) into v_question_count
 from public.test_questions
 where test_id=v_source.id;

 select count(*) into v_key_count
 from public.test_questions tq
 join public.test_question_answer_keys ak on ak.test_question_id=tq.id
 where tq.test_id=v_source.id;

 if v_question_count=0 then
 raise exception 'This live test has no questions';
 end if;
 if v_key_count<>v_question_count then
 raise exception 'This live test is missing answer keys and cannot be practised yet';
 end if;

 insert into public.tests(
 exam_id,paper_id,subject_id,title,description,mode,creation_type,status,
 duration_seconds,total_marks,instructions,result_visibility,max_attempts,
 shuffle_questions,shuffle_options,show_solutions,created_by,published_at,
 source_live_test_id
 ) values (
 v_source.exam_id,v_source.paper_id,v_source.subject_id,
 'Practice · '||v_source.title,
 coalesce(v_source.description,'Practice version of a completed live test'),
 'practice','generated','published',
 v_source.duration_seconds,v_source.total_marks,v_source.instructions,
 'after_submission',null,false,v_source.shuffle_options,
 v_source.show_solutions,v_student,now(),v_source.id
 ) returning id into v_test_id;

 insert into public.test_questions(
 test_id,question_id,question_version_id,section_title,position,
 marks,negative_marks,is_compulsory
 )
 select v_test_id,question_id,question_version_id,section_title,position,
 marks,negative_marks,is_compulsory
 from public.test_questions
 where test_id=v_source.id
 order by position;

 insert into public.test_question_answer_keys(test_question_id,answer_key,evaluation_rules)
 select new_tq.id,old_ak.answer_key,old_ak.evaluation_rules
 from public.test_questions old_tq
 join public.test_question_answer_keys old_ak on old_ak.test_question_id=old_tq.id
 join public.test_questions new_tq
 on new_tq.test_id=v_test_id and new_tq.question_id=old_tq.question_id
 where old_tq.test_id=v_source.id;

 insert into public.test_attempts(test_id,student_id,attempt_number,status,expires_at,max_score)
 values(v_test_id,v_student,1,'in_progress',
 now()+make_interval(secs=>v_source.duration_seconds),v_source.total_marks)
 returning id into v_attempt_id;

 insert into public.student_responses(attempt_id,test_question_id)
 select v_attempt_id,id from public.test_questions where test_id=v_test_id;

 return jsonb_build_object(
 'test_id',v_test_id,
 'attempt_id',v_attempt_id,
 'question_count',v_question_count,
 'duration_seconds',v_source.duration_seconds
 );
 end;
 $function$
;

CREATE OR REPLACE FUNCTION public.admin_repost_live_test(p_source_id uuid, p_title text, p_starts_at timestamp with time zone, p_ends_at timestamp with time zone, p_use_latest boolean DEFAULT false)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare actor uuid:=auth.uid();t public.tests%rowtype;tid uuid;tqid uuid;item record;vid uuid;n integer;reserved uuid[]:='{}';
begin
 if actor is null or not public.is_mockmaster_admin() then raise exception 'Admin access required' using errcode='42501';end if;
 if trim(coalesce(p_title,''))='' or p_starts_at is null or p_ends_at is null or p_starts_at<=now() or p_ends_at<=p_starts_at or p_use_latest is null then raise exception 'Enter a name and valid future schedule';end if;
 select * into t from public.tests where id=p_source_id and mode='live' and status='published' and ends_at<=now() for share;
 if not found then raise exception 'Only completed published live tests can be reposted';end if;
 select count(*) into n from public.test_questions where test_id=t.id;if n not between 1 and 300 then raise exception 'Source test question set unavailable';end if;
 if exists(select 1 from public.test_questions tq join public.questions q on q.id=tq.question_id where tq.test_id=t.id and (q.status='archived' or private.assessment_question_reserved(q.id))) then raise exception 'Source contains archived questions; review before reposting';end if;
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
end $function$
;

CREATE OR REPLACE FUNCTION public.student_get_quick_practice_distribution(p_question_count integer DEFAULT 20)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_student uuid:=auth.uid(); v_exam uuid; v_stage uuid; v_result jsonb;
begin
 if v_student is null then raise exception 'Authentication required' using errcode='28000'; end if;
 v_stage:=private.resolve_assessment_stage();select exam_id into v_exam from public.exam_stages where id=v_stage;
 with eligible as (
  select q.id,coalesce(p.name,'Paper') paper_name,coalesce(s.name,'Uncategorised') subject_name,
   coalesce(u.name,'Uncategorised') unit_name,
   case when q.source_type='previous_year' then 'PYQ' else 'Other' end source_name
  from public.questions q join public.papers p on p.id=q.paper_id
  left join public.subjects s on s.id=q.subject_id left join public.units u on u.id=q.unit_id
  join lateral(select v.id from public.question_versions v where v.question_id=q.id order by v.version_number desc limit 1)v on true
  join public.question_version_answer_keys ak on ak.question_version_id=v.id
  where q.exam_id=v_exam and p.stage_id=v_stage and q.status='approved' and q.question_type='single_choice' and public.student_context_allowed(q.exam_id,q.paper_id,q.subject_id)
   and not private.assessment_question_reserved(q.id)
 ), picked as(select * from eligible where id=any(public.pick_complete_question_groups((select array_agg(id order by random()) from eligible),greatest(1,least(300,coalesce(p_question_count,20)))))),
 pc as(select jsonb_agg(jsonb_build_object('name',paper_name,'count',n) order by paper_name) j from(select paper_name,count(*) n from picked group by paper_name)x),
 uc as(select jsonb_agg(jsonb_build_object('name',subject_name||' · '||unit_name,'count',n) order by subject_name,unit_name) j from(select subject_name,unit_name,count(*) n from picked group by subject_name,unit_name)x),
 sc as(select jsonb_agg(jsonb_build_object('name',source_name,'count',n) order by source_name) j from(select source_name,count(*) n from picked group by source_name)x)
 select jsonb_build_object('available',(select count(*) from eligible),'selected',(select count(*) from picked),'papers',coalesce((select j from pc),'[]'::jsonb),'units',coalesce((select j from uc),'[]'::jsonb),'sources',coalesce((select j from sc),'[]'::jsonb)) into v_result;
 return v_result;
end; $function$
;
