
-- Shared generated assessment engine. No new question bank or answer data copies outside normal snapshots.
alter table public.tests add column assessment_config jsonb;
alter table public.tests add column assessment_request_id uuid;
create unique index tests_assessment_request_unique on public.tests(created_by,assessment_request_id) where assessment_request_id is not null;
create index if not exists phase3_questions_selection_idx on public.questions(exam_id,paper_id,subject_id,language_code,status);
create index if not exists phase3_questions_group_idx on public.questions(exam_id,paper_id,subject_id,stimulus_group_id) where stimulus_group_id is not null;
create index if not exists phase3_attempt_student_status_idx on public.test_attempts(student_id,status,submitted_at desc);
create index if not exists phase3_test_question_question_idx on public.test_questions(question_id,test_id);

-- Respect declared paper subject policy. Multiple elective selections require a later enrollment model.
create or replace function public.student_context_allowed(p_exam uuid,p_paper uuid,p_subject uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select auth.uid() is not null and exists(
 select 1 from public.student_exam_preferences ep join public.exams e on e.id=ep.exam_id and e.is_active and e.engine_ready
 where ep.student_id=auth.uid() and ep.exam_id=p_exam
 and (p_paper is null or exists(select 1 from public.papers p left join public.paper_rules pr on pr.paper_id=p.id where p.id=p_paper and p.exam_id=e.id and p.is_active and coalesce(pr.subject_mode,'all')<>'multiple'))
 and (p_subject is null or exists(select 1 from public.subjects s join public.papers p on p.id=s.paper_id left join public.paper_rules pr on pr.paper_id=p.id
 where s.id=p_subject and s.exam_id=e.id and p.exam_id=e.id and s.is_active and p.is_active and (p_paper is null or p.id=p_paper)
 and coalesce(pr.subject_mode,'all')<>'multiple'
 and (not (coalesce(pr.subject_mode,'all')='one' or exists(select 1 from public.exam_full_length_patterns f where f.audience_paper_id=p.id)) or ep.selected_subject_id=s.id)))
 )
$$;
revoke all on function public.student_context_allowed(uuid,uuid,uuid) from public,anon;
grant execute on function public.student_context_allowed(uuid,uuid,uuid) to authenticated;

-- For generated practice, reserve published live questions until their schedule and release conditions finish.
create function private.assessment_question_reserved(p_question_id uuid)
returns boolean language sql stable set search_path='' as $$
 select exists(select 1 from public.test_questions tq join public.tests t on t.id=tq.test_id
 where tq.question_id=p_question_id and t.mode='live' and t.status='published'
 and (t.ends_at is null or t.ends_at>now() or (
 t.result_visibility='manual' and (not exists(select 1 from public.test_attempts a where a.test_id=t.id and a.status in ('submitted','auto_submitted'))
 or exists(select 1 from public.test_attempts a where a.test_id=t.id and a.status in ('submitted','auto_submitted') and (a.result_published_at is null or a.result_published_at>now()))))))
$$;
revoke all on function private.assessment_question_reserved(uuid) from public,anon,authenticated;

-- Backward-compatible exam/stage resolution for old clients. Ambiguous multi-exam selection requires explicit context.
create function private.resolve_assessment_stage(p_exam_id uuid default null)
returns uuid language plpgsql stable set search_path='' as $$
declare ids uuid[];
begin
 select array_agg(s.id order by s.id) into ids from public.exam_stages s join public.exams e on e.id=s.exam_id
 join public.student_exam_preferences ep on ep.exam_id=e.id and ep.student_id=auth.uid()
 where e.is_active and e.engine_ready and (p_exam_id is null or e.id=p_exam_id)
 and exists(select 1 from public.papers p where p.stage_id=s.id and p.is_active and public.student_context_allowed(e.id,p.id,null));
 if coalesce(cardinality(ids),0)<>1 then raise exception 'Select an explicit examination and stage';end if;
 return ids[1];
end $$;
revoke all on function private.resolve_assessment_stage(uuid) from public,anon,authenticated;

-- Validate all inputs, resolve an immutable saved rule, select complete groups, and create test + attempt atomically.
create function public.student_start_assessment(p_request jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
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
 if exists(select 1 from unnest(unit_ids) x where x is null or not exists(select 1 from public.units u join public.subjects s on s.id=u.subject_id join public.papers p on p.id=s.paper_id where u.id=x and p.stage_id=stid and (cardinality(paper_ids)=0 or p.id=any(paper_ids)) and (cardinality(subject_ids)=0 or s.id=any(subject_ids)) and public.student_context_allowed(eid,p.id,s.id))) then raise exception 'Invalid unit filter';end if;
 if exists(select 1 from unnest(topic_ids) x where x is null or not exists(select 1 from public.topics tp join public.units u on u.id=tp.unit_id join public.subjects s on s.id=u.subject_id join public.papers p on p.id=s.paper_id where tp.id=x and p.stage_id=stid and (cardinality(paper_ids)=0 or p.id=any(paper_ids)) and (cardinality(subject_ids)=0 or s.id=any(subject_ids)) and (cardinality(unit_ids)=0 or u.id=any(unit_ids)) and public.student_context_allowed(eid,p.id,s.id))) then raise exception 'Invalid topic filter';end if;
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
 and (lang is null or q.language_code=lang)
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
end $$;
revoke all on function public.student_start_assessment(jsonb) from public,anon;
grant execute on function public.student_start_assessment(jsonb) to authenticated;

-- Legacy entry points now call the common engine, not temporary tables.
create or replace function public.student_start_practice_test(p_exam_id uuid,p_paper_id uuid,p_subject_id uuid default null,p_unit_ids uuid[] default null,p_question_count integer default 50,p_duration_seconds integer default 3000,p_language_code text default 'en',p_source text default 'all')
returns jsonb language plpgsql security definer set search_path='' as $$
declare stid uuid;
begin
 if auth.uid() is null then raise exception 'Authentication required' using errcode='28000';end if;
 if p_exam_id is null or p_paper_id is null or not public.student_context_allowed(p_exam_id,p_paper_id,p_subject_id) then raise exception 'Exam, paper or subject unavailable for your profile';end if;
 select stage_id into stid from public.papers where id=p_paper_id and exam_id=p_exam_id and is_active;
 return public.student_start_assessment(jsonb_build_object('request_id',gen_random_uuid(),'mode','custom_test','exam_id',p_exam_id,'stage_id',stid,'paper_ids',jsonb_build_array(p_paper_id),'subject_ids',case when p_subject_id is null then '[]'::jsonb else jsonb_build_array(p_subject_id) end,'unit_ids',to_jsonb(coalesce(p_unit_ids,'{}'::uuid[])),'question_count',p_question_count,'duration_seconds',p_duration_seconds,'language',p_language_code,'source',p_source));
end $$;
create or replace function public.student_start_quick_practice(p_kind text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare stid uuid;eid uuid;target integer;src text;
begin
 if auth.uid() is null then raise exception 'Authentication required' using errcode='28000';end if;
 if p_kind is null or p_kind not in ('ten','twenty','bookmarked','surprise') then raise exception 'Invalid quick practice mode';end if;
 stid:=private.resolve_assessment_stage();select exam_id into eid from public.exam_stages where id=stid;
 target:=case p_kind when 'ten' then 10 when 'twenty' then 20 when 'bookmarked' then 20 else floor(random()*21)::integer+10 end;
 src:=case when p_kind='bookmarked' then 'bookmarked' else 'all' end;
 return public.student_start_assessment(jsonb_build_object('request_id',gen_random_uuid(),'mode','quick_practice','exam_id',eid,'stage_id',stid,'source',src,'question_count',target));
end $$;
create or replace function public.student_start_smart_quiz()
returns jsonb language plpgsql security definer set search_path='' as $$
declare stid uuid;eid uuid;
begin
 if auth.uid() is null then raise exception 'Authentication required' using errcode='28000';end if;
 stid:=private.resolve_assessment_stage();select exam_id into eid from public.exam_stages where id=stid;
 return public.student_start_assessment(jsonb_build_object('request_id',gen_random_uuid(),'mode','smart_quiz','exam_id',eid,'stage_id',stid));
end $$;
revoke all on function public.student_start_practice_test(uuid,uuid,uuid,uuid[],integer,integer,text,text),public.student_start_quick_practice(text),public.student_start_smart_quiz() from public,anon;
grant execute on function public.student_start_practice_test(uuid,uuid,uuid,uuid[],integer,integer,text,text),public.student_start_quick_practice(text),public.student_start_smart_quiz() to authenticated;

-- Original paper catalogue only; customized previous-year practice remains a filter in Build Your Test.
create function public.student_list_original_pyqs(p_exam_id uuid,p_stage_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
 if auth.uid() is null then raise exception 'Authentication required' using errcode='28000';end if;
 if not public.student_context_allowed(p_exam_id,null,null) or not exists(select 1 from public.exam_stages where id=p_stage_id and exam_id=p_exam_id) then raise exception 'Exam or stage unavailable for your profile';end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',t.id,'title',t.title,'year',t.pyq_year,'session',t.pyq_session,'shift',t.pyq_shift,'paper_id',t.paper_id,'paper_name',p.name,'subject_id',t.subject_id,'subject_name',s.name,'duration_seconds',t.duration_seconds,'total_marks',t.total_marks,'question_count',(select count(*) from public.test_questions tq where tq.test_id=t.id),'max_attempts',t.max_attempts,'show_solutions',t.show_solutions) order by t.pyq_year desc,t.pyq_session,t.pyq_shift,t.id),'[]'::jsonb) into result
 from public.tests t join public.papers p on p.id=t.paper_id and p.stage_id=p_stage_id left join public.subjects s on s.id=t.subject_id
 where t.exam_id=p_exam_id and t.pyq_year is not null and t.status='published' and t.mode='practice' and t.creation_type='admin' and public.student_context_allowed(t.exam_id,t.paper_id,t.subject_id)
 and exists(select 1 from public.test_questions tq where tq.test_id=t.id)
 and not exists(select 1 from public.test_questions tq where tq.test_id=t.id and (private.assessment_question_reserved(tq.question_id) or not exists(select 1 from public.test_question_answer_keys k where k.test_question_id=tq.id)));
 return result;
end $$;
revoke all on function public.student_list_original_pyqs(uuid,uuid) from public,anon;
grant execute on function public.student_list_original_pyqs(uuid,uuid) to authenticated;
