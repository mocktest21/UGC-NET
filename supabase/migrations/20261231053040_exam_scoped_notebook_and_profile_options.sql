create or replace function private.notebook_question_available(p_actor uuid,p_exam uuid,p_question uuid)
returns boolean language sql stable set search_path='' as $$
 select p_actor=auth.uid() and exists(select 1 from public.questions q join public.papers p on p.id=q.paper_id join public.question_answer_keys k on k.question_id=q.id join public.question_versions v on v.id=k.current_version_id and v.question_id=q.id join public.question_version_answer_keys ak on ak.question_version_id=v.id
 where q.id=p_question and q.exam_id=p_exam and q.status='approved' and v.question_type='single_choice' and public.student_context_allowed(p_exam,q.paper_id,q.subject_id) and not private.assessment_question_reserved(q.id)
 and (q.unit_id is null or exists(select 1 from public.units u where u.id=q.unit_id and u.is_active)) and (q.topic_id is null or exists(select 1 from public.topics tp where tp.id=q.topic_id and tp.is_active))
 and exists(select 1 from public.exam_rule_versions r where r.stage_id=p.stage_id and r.id=(select r2.id from public.exam_rule_versions r2 where r2.stage_id=p.stage_id order by r2.version_number desc limit 1) and (not(r.rule_config?'languages') or r.rule_config->'languages'?q.language_code)))
$$;
revoke all on function private.notebook_question_available(uuid,uuid,uuid) from public,anon,authenticated;
CREATE OR REPLACE FUNCTION public.student_get_personal_notebook()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare actor uuid:=question_report_private.require_student(); eid uuid:=student_workspace_private.primary_exam_id(); result jsonb;
begin
 if eid is null then raise exception 'Primary exam unavailable';end if;
 with eligible as materialized (
 select tq.question_id,tq.question_version_id,tq.id tqid,sr.response,sr.is_correct,a.id attempt_id,a.submitted_at,t.title,
 public.student_result_released(a.id,true) solutions,private.is_bonus_question(ak.evaluation_rules) bonus
 from public.test_attempts a join public.tests t on t.id=a.test_id
 join public.student_responses sr on sr.attempt_id=a.id join public.test_questions tq on tq.id=sr.test_question_id and tq.test_id=a.test_id
 join public.test_question_answer_keys ak on ak.test_question_id=tq.id join public.questions q on q.id=tq.question_id and q.exam_id=eid
 where a.student_id=actor and t.exam_id=eid and public.student_result_released(a.id,false)
 ), history as (
 select question_id,count(*) filter(where response is not null and response not in ('null'::jsonb,'""'::jsonb)) attempt_count,
 count(*) filter(where is_correct) correct_count,count(*) filter(where is_correct=false) incorrect_count
 from eligible where solutions and not bonus group by question_id
 ), latest_by_outcome as (
 select distinct on(question_id,is_correct) * from eligible where solutions and not bonus and is_correct is not null
 order by question_id,is_correct,submitted_at desc nulls last,attempt_id desc
 ), history_rows as (
 select l.is_correct,l.submitted_at,jsonb_build_object('id',q.id,'paper',coalesce(p.name,'Paper not tagged'),'paper_id',q.paper_id,'stage_id',p.stage_id,'eligible',private.notebook_question_available(actor,eid,q.id),'prompt',v.prompt,'stimulus',v.stimulus,'options',v.options,'explanation',v.explanation,'correctAnswer',ak.answer_key,'subject',coalesce(s.name,'Subject not tagged'),'unit',coalesce(u.name,'Unit not tagged'),'response',l.response,'testTitle',l.title,'date',l.submitted_at,'attemptCount',h.attempt_count,'correctCount',h.correct_count,'incorrectCount',h.incorrect_count,'wrongCount',h.incorrect_count) item
 from latest_by_outcome l join history h on h.question_id=l.question_id join public.questions q on q.id=l.question_id
 join public.question_versions v on v.id=l.question_version_id join public.test_question_answer_keys ak on ak.test_question_id=l.tqid
 left join public.papers p on p.id=q.paper_id left join public.subjects s on s.id=q.subject_id left join public.units u on u.id=q.unit_id
 ), bookmark_rows as (
 select b.created_at,jsonb_build_object('id',q.id,'paper',coalesce(p.name,'Paper not tagged'),'paper_id',q.paper_id,'stage_id',p.stage_id,'eligible',private.notebook_question_available(actor,eid,q.id),'prompt',v.prompt,'stimulus',v.stimulus,'options',v.options,
 'explanation',case when e.solutions then v.explanation else null end,'correctAnswer',case when e.solutions and not private.is_bonus_question(ak.evaluation_rules) then ak.answer_key else null end,
 'subject',coalesce(s.name,'Subject not tagged'),'unit',coalesce(u.name,'Unit not tagged')) item
 from public.bookmarks b join public.questions q on q.id=b.question_id
 join lateral(select * from eligible e where e.question_id=q.id order by e.submitted_at desc nulls last,e.attempt_id desc limit 1)e on true
 join public.question_versions v on v.id=e.question_version_id left join public.test_question_answer_keys ak on ak.test_question_id=e.tqid
 left join public.papers p on p.id=q.paper_id left join public.subjects s on s.id=q.subject_id left join public.units u on u.id=q.unit_id where b.student_id=actor
 )
 select jsonb_build_object('bookmarks',coalesce((select jsonb_agg(item order by created_at desc) from bookmark_rows),'[]'::jsonb),
 'correct',coalesce((select jsonb_agg(item order by submitted_at desc) from history_rows where is_correct),'[]'::jsonb),
 'incorrect',coalesce((select jsonb_agg(item order by submitted_at desc) from history_rows where not is_correct),'[]'::jsonb),'exam_id',eid,'revision_candidates',coalesce((select jsonb_agg(jsonb_build_object('stage_id',stage_id,'count',n) order by stage_id) from (select (x.item->>'stage_id')::uuid stage_id,count(distinct x.item->>'id') n from (select item from bookmark_rows union all select item from history_rows where not is_correct and (item->>'correctCount')::int=0) x where (x.item->>'eligible')::boolean and x.item->>'stage_id' is not null group by 1) c),'[]'::jsonb)) into result;
 return result;
end $function$;
CREATE OR REPLACE FUNCTION public.student_workspace_revision_counts(p_exam_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare actor uuid:=question_report_private.require_student();eid uuid:=student_workspace_private.primary_exam_id();n jsonb;bad jsonb;marks jsonb;
begin
 if eid is null or eid is distinct from p_exam_id then raise exception 'Primary exam changed; refresh' using errcode='22023';end if;
 n:=public.student_get_personal_notebook();
 select coalesce(jsonb_agg(x),'[]'::jsonb) into bad from jsonb_array_elements(n->'incorrect') x join public.questions q on q.id=(x->>'id')::uuid where q.exam_id=eid and (x->>'eligible')::boolean;
 select coalesce(jsonb_agg(x),'[]'::jsonb) into marks from jsonb_array_elements(n->'bookmarks') x join public.questions q on q.id=(x->>'id')::uuid where q.exam_id=eid and (x->>'eligible')::boolean;
 return jsonb_build_object('incorrect',jsonb_array_length(bad),'bookmarks',jsonb_array_length(marks),'eligible',(select count(*) from (select x->>'id' id from jsonb_array_elements(bad) x where coalesce((x->>'correctCount')::integer,0)=0 union select x->>'id' from jsonb_array_elements(marks) x) eligible));
end $function$;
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
 if rule.id is null then raise exception 'Exam stage rules are not configured';end if;
 cfg:=coalesce(rule.rule_config,'{}'::jsonb);defaults:=jsonb_strip_nulls(jsonb_build_object('marks',(select marks_per_correct from public.exam_stages where id=stid),'negative_marks',(select negative_marks_per_incorrect from public.exam_stages where id=stid)))||coalesce(cfg->'practice_defaults'->mode,'{}'::jsonb);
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
 if src='revision' and (mode<>'smart_quiz' or eid is distinct from student_workspace_private.primary_exam_id()) then raise exception 'Revision must use the primary exam';end if;
 if src not in ('all','pyq','expected','unattempted','incorrect','bookmarked','revision') or diff not in ('mixed','easy','moderate','hard') then raise exception 'Invalid source or difficulty';end if;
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
 count(*) filter(where sr.is_correct) correct_count,
 avg(sr.time_spent_seconds) filter(where sr.time_spent_seconds>0) avg_seconds
 from public.test_attempts a join public.student_responses sr on sr.attempt_id=a.id join public.test_questions tq on tq.id=sr.test_question_id join base b on b.id=tq.question_id join public.test_question_answer_keys hk on hk.test_question_id=tq.id
 where a.student_id=actor and public.student_result_released(a.id,true) and not private.is_bonus_question(hk.evaluation_rules) group by tq.question_id
 ), stats as (
 select b.*,coalesce(h.answered,0) answered,h.last_correct,h.avg_seconds,coalesce(h.correct_count,0) correct_count,
 exists(select 1 from public.bookmarks bm where bm.student_id=actor and bm.question_id=b.id) bookmarked,
 avg(case when h.last_correct then 1.0 when h.last_correct=false then 0.0 else null end) over(partition by b.subject_id,coalesce(b.topic_id,b.unit_id,b.id)) topic_accuracy
 from base b left join hist h on h.question_id=b.id
 ), ranked as (
 select s.*,case when mode='smart_quiz' then
 case when s.last_correct=false then 0 when s.topic_accuracy<0.6 then 1 when s.avg_seconds>90 then 2 when s.answered=0 then 3 when s.bookmarked then 4 else 5 end
 else case when s.answered=0 then 0 else 1 end end priority,
 case src when 'unattempted' then s.answered=0 when 'incorrect' then s.last_correct=false when 'bookmarked' then s.bookmarked when 'revision' then private.notebook_question_available(actor,eid,s.id) and (s.last_correct=false and s.correct_count=0 or (s.bookmarked and exists(select 1 from public.test_attempts aa join public.student_responses ar on ar.attempt_id=aa.id join public.test_questions atq on atq.id=ar.test_question_id and atq.test_id=aa.test_id where aa.student_id=actor and atq.question_id=s.id and public.student_result_released(aa.id,false)))) else true end source_match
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
end $function$;
CREATE OR REPLACE FUNCTION public.student_exam_workspace()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare s uuid:=question_report_private.require_student();primary_id uuid; rows jsonb;
begin
 select e.id into primary_id from public.student_exam_preferences x join public.exams e on e.id=x.exam_id left join student_workspace_private.primary_exams p on p.student_id=x.student_id and p.exam_id=x.exam_id where x.student_id=s and e.is_active and e.engine_ready order by (p.exam_id is not null) desc,x.created_at,e.display_order,e.id limit 1;
 select coalesce(jsonb_agg(to_jsonb(v) order by v.display_order,v.name),'[]') into rows from (
 select e.id,e.code,e.name,e.display_order,(x.student_id is not null) enrolled,x.selected_subject_id,x.category,x.qualification_goal,x.target_exam_cycle,x.is_pwd,
 coalesce(to_jsonb(o.categories),'[]'::jsonb) categories,coalesce(to_jsonb(o.qualification_goals),'[]'::jsonb) qualification_goals,
 coalesce((select jsonb_agg(c.name order by c.expected_month nulls last,c.name) from public.exam_cycles c where c.exam_id=e.id and c.lifecycle='upcoming'),'[]'::jsonb) target_cycles,
 coalesce((select jsonb_agg(jsonb_build_object('id',g.id,'name',g.name,'display_order',g.display_order) order by g.display_order,g.id) from public.exam_stages g where g.exam_id=e.id),'[]') stages,
 coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'name',p.name,'code',p.code,'stage_id',p.stage_id,'is_compulsory',p.is_compulsory,'subjects',coalesce((select jsonb_agg(jsonb_build_object('id',j.id,'name',j.name,'code',j.code) order by j.display_order,j.id) from public.subjects j where j.exam_id=e.id and j.paper_id=p.id and j.is_active),'[]')) order by p.display_order,p.id) from public.papers p where p.exam_id=e.id and p.is_active),'[]') papers
 from public.exams e left join public.exam_profile_options o on o.exam_id=e.id left join public.student_exam_preferences x on x.exam_id=e.id and x.student_id=s where e.is_active and e.engine_ready
 ) v;
 return jsonb_build_object('primary_exam_id',primary_id,'exams',rows,'unavailable_enrollments',(select count(*) from public.student_exam_preferences x join public.exams e on e.id=x.exam_id where x.student_id=s and not(e.is_active and e.engine_ready)));
end $function$;;
