create or replace function private.result_question_benchmark(p_attempt_id uuid,p_question_id uuid)
returns numeric language sql stable set search_path='' as $$
 select case when t.duration_seconds<=0 then null
 when coalesce(r.rule_config->>'timing_mode','combined')='combined' then
   (case when a.timer_started_at is not null and a.expires_at is not null then greatest(0,extract(epoch from a.expires_at-a.timer_started_at)) else t.duration_seconds end)/nullif((select count(*) from public.test_questions x where x.test_id=t.id),0)
 else (w.x->>'seconds')::numeric/nullif((select count(*) from public.test_questions x where x.test_id=t.id and (case when r.rule_config->>'timing_mode'='per_paper' then (select b->>'paper_id' from jsonb_array_elements(t.full_length_pattern->'blocks') b where x.position between (b->>'from')::int and (b->>'to')::int limit 1) else x.section_title end)=w.x->>'key'),0) end
 from public.test_attempts a join public.tests t on t.id=a.test_id join public.test_questions tq on tq.test_id=t.id and tq.id=p_question_id
 left join public.exam_rule_versions r on r.id=t.exam_rule_version_id
 left join lateral (select x from jsonb_array_elements(coalesce(r.rule_config->'windows','[]'::jsonb)) x where x->>'key'=(case when r.rule_config->>'timing_mode'='per_paper' then (select b->>'paper_id' from jsonb_array_elements(t.full_length_pattern->'blocks') b where tq.position between (b->>'from')::int and (b->>'to')::int limit 1) else tq.section_title end) limit 1) w on true
 where a.id=p_attempt_id
$$;
revoke all on function private.result_question_benchmark(uuid,uuid) from public,anon,authenticated;
create or replace function private.result_comparable_percentile(p_attempt_id uuid)
returns jsonb language plpgsql stable set search_path='' as $$
declare a public.test_attempts%rowtype;t public.tests%rowtype;n bigint;below bigint;ties bigint;
begin
 select * into a from public.test_attempts where id=p_attempt_id and student_id=auth.uid();
 if not found or not public.student_result_released(a.id,false) then return jsonb_build_object('status','unavailable');end if;
 select * into t from public.tests where id=a.test_id;
 if t.creation_type<>'admin' or a.attempt_number<>1 or a.max_score<=0 or a.score is null or t.source_live_test_id is not null then return jsonb_build_object('status','not_comparable');end if;
 select count(*),count(*) filter(where x.score<a.score),count(*) filter(where x.score=a.score) into n,below,ties
 from public.test_attempts x join auth.users u on u.id=x.student_id
 where x.test_id=t.id and x.attempt_number=1 and x.max_score=a.max_score and x.score is not null and x.status in ('submitted','auto_submitted') and not coalesce(u.is_anonymous,false) and coalesce(u.raw_app_meta_data->>'role','student')='student'
 and (t.mode='practice' or (t.status='published' and x.result_published_at<=now() and (t.result_visibility in ('immediate','after_submission','manual') or (t.result_visibility='after_window' and t.ends_at<=now()))));
 if n<10 then return jsonb_build_object('status','insufficient_sample','sample_size',n,'minimum_sample',10);end if;
 return jsonb_build_object('status','available','sample_size',n,'percentile',round(100.0*(below+0.5*ties)/n,2),'method','same_test_first_attempt_midrank','simulation_only',true);
end $$;
revoke all on function private.result_comparable_percentile(uuid) from public,anon,authenticated;
CREATE OR REPLACE FUNCTION public.student_get_preparation_analytics(p_from date DEFAULT NULL::date, p_to date DEFAULT NULL::date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare uid uuid:=question_report_private.require_student(); eid uuid:=student_workspace_private.primary_exam_id(); today date:=(now() at time zone 'Asia/Kolkata')::date; finish date; prior date; result jsonb;
begin
 if uid is null then raise exception 'Authentication required' using errcode='28000'; end if;
 if eid is null then raise exception 'Primary exam unavailable';end if;
 finish:=least(coalesce(p_to,today),today);
 if p_from>finish then raise exception 'Invalid date range'; end if;
 prior:=p_from-(finish-p_from+1);
 with subjects as materialized (
 select distinct s.id,s.exam_id,s.paper_id,case when e.code='UGC_NET' then p.code else s.id::text end paper_code,p.code official_paper_code,p.name paper_name,s.name subject_name,p.display_order paper_order
 from public.student_exam_preferences ep join public.exams e on e.id=ep.exam_id and e.id=eid and e.is_active and e.engine_ready
 join public.subjects s on s.exam_id=e.id and s.is_active join public.papers p on p.id=s.paper_id and p.is_active
 where ep.student_id=uid and public.student_context_allowed(eid,p.id,s.id)
 ), attempts as materialized (
 select a.id,a.test_id,a.score,a.max_score,a.attempt_number,coalesce(a.submitted_at,a.started_at) at_time,(coalesce(a.submitted_at,a.started_at) at time zone 'Asia/Kolkata')::date activity_date,t.title,t.duration_seconds,t.source_reattempt_test_id,t.source_live_test_id,t.test_category,t.exam_rule_version_id,
 floor(extract(epoch from coalesce(a.timer_started_at,a.started_at))*1000)::bigint timing_start_ms,
 floor(extract(epoch from least(coalesce(a.submitted_at,a.started_at),coalesce(a.expires_at,a.submitted_at,a.started_at)))*1000)::bigint timing_end_ms
 from public.test_attempts a join public.tests t on t.id=a.test_id
 where a.student_id=uid and a.status in ('submitted','auto_submitted') and public.student_result_released(a.id,false) and a.score is not null and exists(select 1 from subjects s where s.exam_id=t.exam_id)
 and t.exam_id=eid
 ), responses as materialized (
 select a.id attempt_id,a.activity_date,q.id question_id,q.unit_id,q.topic_id,q.difficulty::text difficulty,s.paper_code,sr.is_correct,sr.awarded_marks,nullif(recorded.seconds,0) seconds, private.result_question_benchmark(a.id,tq.id) benchmark_seconds
 from attempts a join public.student_responses sr on sr.attempt_id=a.id join public.test_questions tq on tq.id=sr.test_question_id and tq.test_id=a.test_id join public.questions q on q.id=tq.question_id join subjects s on s.id=q.subject_id and s.paper_id=q.paper_id
 left join lateral (
 select sum(least(seg.ended_ms,a.timing_end_ms)-greatest(seg.started_ms,a.timing_start_ms))/1000.0 as seconds
 from public.attempt_question_time_segments seg
 where seg.attempt_id=a.id and seg.test_question_id=tq.id and seg.started_ms<a.timing_end_ms and seg.ended_ms>a.timing_start_ms
 ) recorded on true
 where public.student_result_released(a.id,true) and sr.is_correct is not null and sr.response is not null and sr.response not in ('null'::jsonb,'""'::jsonb,'{}'::jsonb,'[]'::jsonb)
 ), recent as materialized (select * from responses where activity_date<=finish and (p_from is null or activity_date>=p_from)),
 periods as (select 'current' period,* from recent union all select 'previous',* from responses where activity_date>=prior and activity_date<p_from),
 stats as (select period,count(*) answered,count(distinct question_id) unique_questions,count(distinct attempt_id) tests,round(100.0*count(*) filter(where is_correct)/nullif(count(*),0),1) accuracy,round(avg(seconds) filter(where seconds>0),1) avg_seconds,count(*) filter(where seconds>0) timed from periods group by period),
 approved as materialized (select q.id,q.unit_id,q.topic_id,q.subject_id,s.paper_code from public.questions q join subjects s on s.id=q.subject_id and s.paper_id=q.paper_id where q.status='approved'),
 seen as materialized (select distinct question_id from responses),
 bank as (select count(*) total,count(seen.question_id) attempted from approved left join seen on seen.question_id=approved.id),
 papers as (select s.paper_code,s.official_paper_code,s.paper_id,s.id subject_id,s.paper_order,s.paper_name,s.subject_name,count(q.id) total,count(seen.question_id) attempted from subjects s left join approved q on q.subject_id=s.id left join seen on seen.question_id=q.id group by s.paper_code,s.official_paper_code,s.paper_id,s.id,s.paper_order,s.paper_name,s.subject_name),
 ub as (select u.id,u.name,u.unit_number,s.paper_code,count(q.id) total,count(seen.question_id) covered from public.units u join subjects s on s.id=u.subject_id left join approved q on q.unit_id=u.id and q.subject_id=s.id left join seen on seen.question_id=q.id where u.is_active group by u.id,u.name,u.unit_number,s.paper_code),
 up as (select unit_id,count(*) answered,count(distinct question_id) unique_questions,count(*) filter(where not is_correct) incorrect,round(100.0*count(*) filter(where is_correct)/nullif(count(*),0),1) accuracy,round(avg(seconds) filter(where seconds>0),1) avg_seconds from recent group by unit_id),
 units as (select b.*,coalesce(u.answered,0) answered,coalesce(u.unique_questions,0) unique_questions,coalesce(u.incorrect,0) incorrect,u.accuracy,u.avg_seconds from ub b left join up u on u.unit_id=b.id),
 tb as (select tp.id,tp.name,tp.unit_id,count(q.id) total,count(seen.question_id) covered from public.topics tp join ub u on u.id=tp.unit_id left join approved q on q.topic_id=tp.id and q.unit_id=u.id left join seen on seen.question_id=q.id where tp.is_active group by tp.id,tp.name,tp.unit_id),
 tp_stats as (select topic_id,count(*) answered,count(distinct question_id) unique_questions,count(*) filter(where not is_correct) incorrect,round(100.0*count(*) filter(where is_correct)/nullif(count(*),0),1) accuracy from recent group by topic_id),
 topics as (select b.*,coalesce(t.answered,0) answered,coalesce(t.unique_questions,0) unique_questions,coalesce(t.incorrect,0) incorrect,t.accuracy from tb b left join tp_stats t on t.topic_id=b.id),
 difficulty as (select paper_code,coalesce(difficulty,'unclassified') difficulty,count(*) answered,count(*) filter(where not is_correct) incorrect,round(100.0*count(*) filter(where is_correct)/nullif(count(*),0),1) accuracy from recent group by paper_code,difficulty),
 timing as (select paper_code,count(*) filter(where seconds>0 and benchmark_seconds>0) timed,count(*) total,count(*) filter(where seconds>0 and seconds<=benchmark_seconds and is_correct) fast_correct,count(*) filter(where seconds>benchmark_seconds and benchmark_seconds>0 and is_correct) slow_correct,count(*) filter(where seconds>0 and seconds<=benchmark_seconds and not is_correct) fast_incorrect,count(*) filter(where seconds>benchmark_seconds and benchmark_seconds>0 and not is_correct) slow_incorrect from recent group by paper_code),
 activity as (select activity_date as activity_day,count(distinct question_id) questions,count(distinct attempt_id) tests,round(100.0*count(*) filter(where is_correct)/nullif(count(*),0),1) accuracy from responses group by activity_date),
 mock_blocks as (
 select tq.test_id,q.paper_id,q.subject_id,tq.section_title,tq.marks,tq.negative_marks,count(*) n
 from public.test_questions tq join public.questions q on q.id=tq.question_id join subjects s on s.id=q.subject_id and s.paper_id=q.paper_id
 where exists(select 1 from attempts a where a.test_id=tq.test_id and a.test_category='full_length' and a.source_reattempt_test_id is null and a.source_live_test_id is null)
 group by tq.test_id,q.paper_id,q.subject_id,tq.section_title,tq.marks,tq.negative_marks
 ), mock_tests as (
 select b.test_id, md5(jsonb_build_array(t.duration_seconds,t.total_marks,coalesce(rv.rule_config->>'timing_mode','combined'),coalesce(rv.rule_config->'windows','[]'::jsonb),jsonb_agg(to_jsonb(b)-'test_id' order by b.paper_id,b.subject_id,b.section_title,b.marks,b.negative_marks))::text) signature
 from mock_blocks b join public.tests t on t.id=b.test_id left join public.exam_rule_versions rv on rv.id=t.exam_rule_version_id
 group by b.test_id,t.duration_seconds,t.total_marks,rv.rule_config
 having sum(b.n)=(select count(*) from public.test_questions tq where tq.test_id=b.test_id)
 ), mocks_all as (
 select a.id,a.title,a.at_time,a.activity_date,a.score,a.max_score,m.signature,
 case when public.student_result_released(a.id,true) and a.max_score=300 and a.duration_seconds=10800 and (select count(*) from public.test_questions tq where tq.test_id=a.test_id)=150 and not exists(select 1 from public.test_questions tq join public.questions q on q.id=tq.question_id join public.papers p on p.id=q.paper_id where tq.test_id=a.test_id and (tq.marks<>2 or tq.negative_marks<>0 or p.code not in ('PAPER_1','PAPER_2'))) and (select code from public.exams where id=eid)='UGC_NET'
 then (select count(*) from public.test_questions tq join public.questions q on q.id=tq.question_id join public.papers p on p.id=q.paper_id where tq.test_id=a.test_id and p.code='PAPER_1')=50 else false end legacy_stack,
 (select coalesce(sum(sr.awarded_marks),0) from public.student_responses sr join public.test_questions tq on tq.id=sr.test_question_id join public.questions q on q.id=tq.question_id join public.papers p on p.id=q.paper_id where sr.attempt_id=a.id and p.code='PAPER_1' and public.student_result_released(a.id,true)) paper1,
 (select coalesce(sum(sr.awarded_marks),0) from public.student_responses sr join public.test_questions tq on tq.id=sr.test_question_id join public.questions q on q.id=tq.question_id join public.papers p on p.id=q.paper_id where sr.attempt_id=a.id and p.code='PAPER_2' and public.student_result_released(a.id,true)) paper2
 from attempts a join mock_tests m on m.test_id=a.test_id where a.attempt_number=1 and a.max_score>0
 ), cohort as (select signature from mocks_all where activity_date<=finish and (p_from is null or activity_date>=p_from) order by at_time desc,id limit 1),
 mocks as (select m.* from mocks_all m join cohort c on c.signature=m.signature),
 current_mocks as (select * from mocks where activity_date<=finish and (p_from is null or activity_date>=p_from)), recent_mocks as (select * from current_mocks order by at_time desc,id limit 8)
 select jsonb_build_object(
 'current',coalesce((select to_jsonb(s) from stats s where period='current'),'{}'::jsonb),
 'previous',case when prior is not null then coalesce((select to_jsonb(s) from stats s where period='previous'),'{}'::jsonb) else null end,
 'bank',(select to_jsonb(b) from bank b),
 'papers',coalesce((select jsonb_agg(to_jsonb(b) order by paper_order,paper_name,subject_name) from papers b),'[]'::jsonb),
 'units',coalesce((select jsonb_agg(to_jsonb(u) order by paper_code,unit_number,name) from units u),'[]'::jsonb),
 'topics',coalesce((select jsonb_agg(to_jsonb(t) order by name) from topics t),'[]'::jsonb),
 'difficulty',coalesce((select jsonb_agg(to_jsonb(d) order by difficulty) from difficulty d),'[]'::jsonb),
 'timing',coalesce((select jsonb_agg(to_jsonb(t)) from timing t),'[]'::jsonb),
 'activity',coalesce((select jsonb_agg(to_jsonb(a) order by activity_day) from activity a),'[]'::jsonb),
 'mocks',coalesce((select jsonb_agg(to_jsonb(m) order by at_time,id) from recent_mocks m),'[]'::jsonb),
 'exam_id',eid,'mock_max',(select max(max_score) from current_mocks),'mock_best',(select max(score) from current_mocks),'mock_avg',(select round(avg(score),1) from current_mocks),'previous_mock_avg',(select round(avg(score),1) from mocks where activity_date>=prior and activity_date<p_from),
 'from',p_from,'to',finish,'today',today) into result;
 return result;
end $function$;
CREATE OR REPLACE FUNCTION public.student_start_preparation_drill(p_paper_code text, p_unit_id uuid DEFAULT NULL::uuid, p_difficulty text DEFAULT NULL::text, p_unattempted boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare stid uuid;eid uuid:=student_workspace_private.primary_exam_id();pid uuid;sid uuid;
begin
 perform question_report_private.require_student();if eid is null then raise exception 'Primary exam unavailable';end if;
 if (p_unit_id is null and coalesce(lower(p_difficulty),'') not in ('easy','moderate','hard')) or (p_unit_id is not null and p_difficulty is not null) then raise exception 'Select one unit or difficulty';end if;
 select p.id,p.stage_id,s.id into pid,stid,sid from public.papers p join public.subjects s on s.paper_id=p.id where p.exam_id=eid and p.is_active and s.is_active and (s.id::text=p_paper_code or lower(p.code)=lower(p_paper_code)) and public.student_context_allowed(eid,p.id,s.id) and (p_unit_id is null or exists(select 1 from public.units u where u.id=p_unit_id and u.subject_id=s.id and u.is_active)) order by p.display_order,s.display_order,s.id limit 1;
 if pid is null then raise exception 'Selected paper or unit unavailable';end if;
 return public.student_start_assessment(jsonb_build_object('request_id',gen_random_uuid(),'mode','custom_test','exam_id',eid,'stage_id',stid,'paper_ids',jsonb_build_array(pid),'subject_ids',jsonb_build_array(sid),'unit_ids',case when p_unit_id is null then '[]'::jsonb else jsonb_build_array(p_unit_id) end,'difficulty',coalesce(lower(p_difficulty),'mixed'),'question_count',50,'source',case when p_unattempted then 'unattempted' else 'all' end));
end $function$;
CREATE OR REPLACE FUNCTION public.student_get_attempt_diagnostics(p_attempt_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
 a public.test_attempts%rowtype;
 t public.tests%rowtype;
 timer_start timestamptz;
 elapsed numeric;
 allowed numeric;
 origin_ms bigint;
 finish_ms bigint;
 meta jsonb;
 segments jsonb;
begin
 perform question_report_private.require_student();
 select * into a from public.test_attempts where id=p_attempt_id and student_id=auth.uid() and status in ('submitted','auto_submitted');
 if not found or not public.student_result_released(p_attempt_id,false) then raise exception 'Completed attempt not found'; end if;
 select * into t from public.tests where id=a.test_id;
 timer_start:=nullif(to_jsonb(a)->>'timer_started_at','')::timestamptz;
 if timer_start is not null and a.submitted_at is not null and a.expires_at is not null and a.expires_at>=timer_start then
   allowed:=extract(epoch from a.expires_at-timer_start);
   elapsed:=greatest(0,extract(epoch from least(a.submitted_at,a.expires_at)-timer_start));
 else
   allowed:=nullif(t.duration_seconds,0);
   elapsed:=a.time_taken_seconds;
 end if;
 origin_ms:=floor(extract(epoch from coalesce(timer_start,a.started_at))*1000)::bigint;
 finish_ms:=floor(extract(epoch from least(a.submitted_at,coalesce(a.expires_at,a.submitted_at)))*1000)::bigint;
 select coalesce(jsonb_agg(jsonb_build_object('question_id',tq.id,'bank_question_id',q.id,'unit_id',q.unit_id,'unit',u.name,'topic_id',q.topic_id,'topic',tp.name,'paper',p.name,'paper_id',q.paper_id,'exam_id',q.exam_id,'section',tq.section_title,'benchmark_seconds',private.result_question_benchmark(a.id,tq.id),'difficulty',q.difficulty) order by coalesce(sr.display_position,tq.position)),'[]'::jsonb)
 into meta from public.student_responses sr
 join public.test_questions tq on tq.id=sr.test_question_id and tq.test_id=a.test_id
 join public.questions q on q.id=tq.question_id
 left join public.units u on u.id=q.unit_id
 left join public.topics tp on tp.id=q.topic_id
 left join public.papers p on p.id=q.paper_id
 where sr.attempt_id=a.id;
 select coalesce(jsonb_agg(jsonb_build_object('question_id',s.test_question_id,'start_ms',greatest(0,s.started_ms-origin_ms),'end_ms',least(s.ended_ms,finish_ms)-origin_ms) order by s.started_ms),'[]'::jsonb)
 into segments from public.attempt_question_time_segments s
 where s.attempt_id=a.id and s.started_ms<finish_ms and s.ended_ms>origin_ms;
 return jsonb_build_object('duration_seconds',allowed,'elapsed_seconds',elapsed,'metadata',meta,'segments',segments);
end;
$function$;
CREATE OR REPLACE FUNCTION public.student_get_attempt_result(p_attempt_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_student uuid := auth.uid();
  v_attempt public.test_attempts%rowtype;
  v_test public.tests%rowtype;
  v_root_test uuid;
  v_questions jsonb;
  v_history jsonb;
  v_solutions boolean;
begin
  perform question_report_private.require_student();

  select * into v_attempt
  from public.test_attempts
  where id = p_attempt_id and student_id = v_student;

  if not found then raise exception 'Attempt not found'; end if;
  if v_attempt.status not in ('submitted','auto_submitted') then
    raise exception 'Result is not available until submission';
  end if;

  select * into v_test from public.tests where id = v_attempt.test_id;
  if not public.student_result_released(v_attempt.id,false) then
    raise exception 'Result awaited — your result will appear once released';
  end if;
  -- Do not expose answer keys or explanations for restricted solutions.
  v_solutions:=public.student_result_released(v_attempt.id,true);
  v_root_test := coalesce(v_test.source_reattempt_test_id, v_test.source_live_test_id, v_test.id);

  select coalesce(jsonb_agg(jsonb_build_object(
    'question_id', tq.id,'bank_question_id',tq.question_id,
    'position', coalesce(sr.display_position,tq.position),
    'question_type', qv.question_type,
    'prompt', qv.prompt,
    'stimulus', qv.stimulus,
    'options', qv.options,
    'explanation', case when v_solutions then qv.explanation else null end,
    'response', sr.response,
    'is_correct', case when v_solutions then sr.is_correct else null end,
    'awarded_marks', case when v_solutions then sr.awarded_marks else null end,
    'marks', tq.marks,
    'negative_marks', tq.negative_marks,
    'answer_key', case when v_solutions and not private.is_bonus_question(ak.evaluation_rules) then ak.answer_key else null end,
    'evaluation_status',case when v_solutions and private.is_bonus_question(ak.evaluation_rules) then 'dropped_award_all' else null end
  ) order by coalesce(sr.display_position,tq.position)), '[]'::jsonb)
  into v_questions
  from public.student_responses sr
  join public.test_questions tq on tq.id = sr.test_question_id
  join public.question_versions qv on qv.id = tq.question_version_id
  join public.test_question_answer_keys ak on ak.test_question_id = tq.id
  where sr.attempt_id = p_attempt_id;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', a.id,
    'attempt_number', a.attempt_number,
    'status', a.status,
    'score', a.score,
    'max_score', a.max_score,
    'accuracy', a.accuracy,
    'correct_count', a.correct_count,
    'incorrect_count', a.incorrect_count,
    'unanswered_count', a.unanswered_count,
    'time_taken_seconds', a.time_taken_seconds,
    'started_at', a.started_at,
    'submitted_at', a.submitted_at
  ) order by a.attempt_number), '[]'::jsonb)
  into v_history
  from public.test_attempts a
  join public.tests history_test on history_test.id = a.test_id
  where a.student_id = v_student
    and a.status in ('submitted','auto_submitted')
    and history_test.exam_id is not distinct from v_test.exam_id
    and public.student_result_released(a.id,false)
    and (
      history_test.id = v_root_test
      or history_test.source_reattempt_test_id = v_root_test
      or history_test.source_live_test_id = v_root_test
    );

  return jsonb_build_object(
    'attempt', jsonb_build_object(
      'id', v_attempt.id,
      'test_id', v_attempt.test_id,
      'attempt_number', v_attempt.attempt_number,
      'status', v_attempt.status,
      'score', v_attempt.score,
      'max_score', v_attempt.max_score,
      'accuracy', v_attempt.accuracy,
      'correct_count', v_attempt.correct_count,
      'incorrect_count', v_attempt.incorrect_count,
      'unanswered_count', v_attempt.unanswered_count,
      'dropped_count',v_attempt.dropped_count,
      'questions_attempted', v_attempt.questions_attempted,
      'time_taken_seconds', v_attempt.time_taken_seconds,
      'submitted_at', v_attempt.submitted_at
    ),
    'test', jsonb_build_object(
      'id', v_test.id,'exam_id',v_test.exam_id,'duration_seconds',nullif(v_test.duration_seconds,0),
      'title', v_test.title,
      'mode', v_test.mode,
      'show_solutions', v_solutions,
      'source_live_test_id', v_test.source_live_test_id
    ),
    'questions', v_questions,
    'history', v_history,'qualification',public.student_get_mock_qualification(v_attempt.id),'percentile',private.result_comparable_percentile(v_attempt.id)
  );
end;
$function$;
CREATE OR REPLACE FUNCTION public.student_get_mock_qualification(p_attempt_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare a public.test_attempts%rowtype; t public.tests%rowtype; r public.exam_rule_versions%rowtype; c jsonb; s record; qualifies boolean; overall boolean; sections jsonb:='[]'; section_score numeric; threshold numeric; actual numeric; category text; goal text;
begin
 perform question_report_private.require_student();
 select * into a from public.test_attempts where id=p_attempt_id and student_id=auth.uid();
 if not found or not public.student_result_released(a.id,false) then raise exception 'Result unavailable';end if;
 select * into t from public.tests where id=a.test_id;
 select * into r from public.exam_rule_versions where id=t.exam_rule_version_id;
 if not found then return jsonb_build_object('status','not_configured');end if;
 category:=lower(trim(coalesce(a.exam_rule_profile->>'category','')));goal:=lower(trim(coalesce(a.exam_rule_profile->>'goal','')));
 select x into c from jsonb_array_elements(r.rule_config->'qualification') x
 where lower(trim(x->>'goal'))=goal and lower(trim(x->>'category')) in (category,'*')
 order by case when lower(trim(x->>'category'))=category then 0 else 1 end limit 1;
 if not found then return jsonb_build_object('status','not_configured','rule_version',r.version_number);end if;
 actual:=case when c->>'unit'='percentage' then a.score*100/nullif(a.max_score,0) else a.score end;
 threshold:=(c->>'minimum')::numeric;overall:=coalesce(actual>=threshold,false);qualifies:=overall;
 if c ? 'section_minimums' and c->'section_minimums'<>'{}'::jsonb and not public.student_result_released(a.id,true) then
  return jsonb_build_object('status','section_details_restricted','overall_met',overall,'rule_version',r.version_number,'simulation_only',true);
 end if;
 for s in select * from jsonb_each_text(coalesce(c->'section_minimums','{}'::jsonb)) loop
  select coalesce(sum(sr.awarded_marks),0) into section_score from public.student_responses sr join public.test_questions tq on tq.id=sr.test_question_id where sr.attempt_id=a.id and tq.test_id=t.id and tq.section_title=s.key;
  qualifies:=qualifies and section_score>=s.value::numeric;
  sections:=sections||jsonb_build_array(jsonb_build_object('section',s.key,'minimum',s.value::numeric,'score',section_score,'met',section_score>=s.value::numeric));
 end loop;
 return jsonb_build_object('status','evaluated','simulation_only',true,'rule_version',r.version_number,'goal',c->>'goal','category',category,'unit',c->>'unit','threshold',threshold,'actual',actual,'overall_met',overall,'sections',sections,'meets_configured_threshold',qualifies);
end $function$;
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
 if v_source.test_category='full_length' then return public.student_start_rule_full_length_test(v_source.id);end if;
 if v_source.pyq_year is not null then return public.student_start_fixed_pyq(v_source.id);end if;
 select * into root_row from public.tests where id=v_root_test;
 if root_row.test_category='full_length' then return public.student_start_rule_full_length_test(root_row.id);end if;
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
 $function$;;
