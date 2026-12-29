
-- Only new drafts can revise official keys or award a dropped-question bonus.
-- Existing published tests and historical results are never silently regraded.
alter table public.test_attempts add column dropped_count integer not null default 0 check(dropped_count>=0);
create function private.is_bonus_question(p_rules jsonb) returns boolean language sql immutable set search_path='' as $$
 select coalesce(p_rules->>'mockbuddy_dropped_policy'='award_all',false)
$$;
revoke all on function private.is_bonus_question(jsonb) from public,anon,authenticated;
create function private.rule_awarded_marks(p_response jsonb,p_answer jsonb,p_rules jsonb,p_marks numeric,p_negative numeric)
returns numeric language sql immutable set search_path='' as $$
 select case when private.is_bonus_question(p_rules) then p_marks
 when p_response is null or p_response in ('null'::jsonb,'""'::jsonb) then 0
 when public.mm_response_is_correct(p_response,p_answer) then p_marks else -p_negative end
$$;
revoke all on function private.rule_awarded_marks(jsonb,jsonb,jsonb,numeric,numeric) from public,anon,authenticated;
create function public.admin_revise_draft_question_evaluation(p_test_question_id uuid,p_action text,p_correct_option_id text,p_reason text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid();t public.tests%rowtype;tq public.test_questions%rowtype; oldkey public.test_question_answer_keys%rowtype;newkey jsonb;newrules jsonb; original record;
begin
 if actor is null or not public.is_mockmaster_admin() then raise exception 'Admin access required' using errcode='42501';end if;
 if p_action is null or p_action not in ('correct_key','drop_award_all','restore_original') or p_reason is null or length(trim(p_reason)) not between 3 and 1000 then raise exception 'Select a supported action and provide a reason';end if;
 select * into tq from public.test_questions where id=p_test_question_id;
 if not found then raise exception 'Unknown test question';end if;
 select * into t from public.tests where id=tq.test_id for update;
 if t.status<>'draft' or exists(select 1 from public.test_attempts where test_id=t.id) then raise exception 'Published tests and attempt history are immutable; create a corrected test version';end if;
 select * into oldkey from public.test_question_answer_keys where test_question_id=tq.id for update;
 if not found then raise exception 'Answer snapshot missing';end if;
 select k.answer_key,k.evaluation_rules,v.question_type,v.options into original from public.question_version_answer_keys k join public.question_versions v on v.id=k.question_version_id where k.question_version_id=tq.question_version_id;
 if not found or original.question_type<>'single_choice' then raise exception 'Only single-choice MCQs supported';end if;
 newkey:=oldkey.answer_key;newrules:=coalesce(oldkey.evaluation_rules,'{}'::jsonb);
 if p_action='correct_key' then
  if p_correct_option_id is null or not exists(select 1 from jsonb_array_elements(original.options) o where o->>'id'=p_correct_option_id) then raise exception 'Invalid corrected option';end if;
  newkey:=jsonb_build_object('correct_option_id',p_correct_option_id);newrules:=newrules-'mockbuddy_dropped_policy';
 elsif p_action='drop_award_all' then newrules:=newrules||'{"mockbuddy_dropped_policy":"award_all"}'::jsonb;
 else newkey:=original.answer_key;newrules:=coalesce(original.evaluation_rules,'{}'::jsonb);end if;
 update public.test_question_answer_keys set answer_key=newkey,evaluation_rules=newrules where test_question_id=tq.id;
 insert into public.admin_audit_logs(admin_id,action,entity_type,entity_id,details) values(actor,'draft_question_evaluation_revised','test',t.id,
 jsonb_build_object('test_question_id',tq.id,'action',p_action,'reason',trim(p_reason),'before_answer',oldkey.answer_key,'before_rules',oldkey.evaluation_rules,'after_answer',newkey,'after_rules',newrules));
 return jsonb_build_object('test_question_id',tq.id,'answer_key',newkey,'evaluation_rules',newrules);
end $$;
revoke all on function public.admin_revise_draft_question_evaluation(uuid,text,text,text) from public,anon;
grant execute on function public.admin_revise_draft_question_evaluation(uuid,text,text,text) to authenticated;

CREATE OR REPLACE FUNCTION public.student_submit_practice_test(p_attempt_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_student uuid:=auth.uid();
  v_attempt public.test_attempts%rowtype;
  v_total integer;
  v_dropped integer;
  v_answered integer;
  v_correct integer;
  v_incorrect integer;
  v_unanswered integer;
  v_score numeric(10,2);
  v_max numeric(10,2);
  v_accuracy numeric(7,4);
  v_status public.attempt_status;
  t public.tests%rowtype;
begin
  if v_student is null then raise exception 'Authentication required' using errcode='28000'; end if;
  select * into v_attempt from public.test_attempts where id=p_attempt_id and student_id=v_student for update;
  if not found then raise exception 'Attempt not found'; end if;
  if v_attempt.status not in ('in_progress') then
    return jsonb_build_object('attempt_id',p_attempt_id,'status',v_attempt.status,'already_submitted',true);
  end if;

  if v_attempt.timer_started_at is null then raise exception 'Start the test before submitting';end if;
  select * into t from public.tests where id=v_attempt.test_id;
  select count(*) filter(where not private.is_bonus_question(ak.evaluation_rules)),
    count(*) filter(where private.is_bonus_question(ak.evaluation_rules)),
    count(*) filter(where not private.is_bonus_question(ak.evaluation_rules) and sr.response is not null and sr.response<>'null'::jsonb and sr.response<>'""'::jsonb),
    count(*) filter(where not private.is_bonus_question(ak.evaluation_rules) and sr.response is not null and sr.response<>'null'::jsonb and sr.response<>'""'::jsonb and public.mm_response_is_correct(sr.response,ak.answer_key)),
    count(*) filter(where not private.is_bonus_question(ak.evaluation_rules) and sr.response is not null and sr.response<>'null'::jsonb and sr.response<>'""'::jsonb and not public.mm_response_is_correct(sr.response,ak.answer_key)),
    coalesce(sum(private.rule_awarded_marks(sr.response,ak.answer_key,ak.evaluation_rules,tq.marks,tq.negative_marks)),0),
    coalesce(sum(tq.marks),0)
  into v_total,v_dropped,v_answered,v_correct,v_incorrect,v_score,v_max
  from public.student_responses sr
  join public.test_questions tq on tq.id=sr.test_question_id
  join public.test_question_answer_keys ak on ak.test_question_id=tq.id
  where sr.attempt_id=p_attempt_id;

  -- v_total excludes dropped questions, which award bonus marks but do not count towards accuracy.
  v_unanswered:=greatest(0,v_total-v_answered);
  v_accuracy:=case when v_answered>0 then round((v_correct::numeric/v_answered)*100,2) else 0 end;
  v_status:=case when v_attempt.expires_at is not null and v_attempt.expires_at<=now() then 'auto_submitted'::public.attempt_status else 'submitted'::public.attempt_status end;

  update public.student_responses sr
  set is_correct=case
        when private.is_bonus_question(ak.evaluation_rules) then null
        when sr.response is null or sr.response='null'::jsonb or sr.response='""'::jsonb then null
        else public.mm_response_is_correct(sr.response,ak.answer_key) end,
      awarded_marks=private.rule_awarded_marks(sr.response,ak.answer_key,ak.evaluation_rules,tq.marks,tq.negative_marks)
  from public.test_questions tq
  join public.test_question_answer_keys ak on ak.test_question_id=tq.id
  where sr.attempt_id=p_attempt_id and sr.test_question_id=tq.id;

  update public.test_attempts
  set status=v_status,submitted_at=coalesce(submitted_at,now()),
      time_taken_seconds=greatest(0,extract(epoch from (least(clock_timestamp(),coalesce(expires_at,clock_timestamp()))-coalesce(timer_started_at,started_at)))::integer),
      questions_attempted=v_answered,dropped_count=v_dropped,correct_count=v_correct,incorrect_count=v_incorrect,
      unanswered_count=v_unanswered,score=v_score,max_score=v_max,accuracy=v_accuracy,
      result_published_at=case when t.mode='live' and t.result_visibility='manual' then null when t.mode='live' and t.result_visibility='after_window' then greatest(now(),t.ends_at) else now() end
  where id=p_attempt_id and student_id=v_student;

  if t.mode='live' and not public.student_result_released(p_attempt_id,false) then return jsonb_build_object('attempt_id',p_attempt_id,'status',v_status,'result_pending',true);end if;
  return jsonb_build_object('attempt_id',p_attempt_id,'status',v_status,'score',v_score,
    'max_score',v_max,'correct',v_correct,'incorrect',v_incorrect,'unattempted',v_unanswered,'dropped_count',v_dropped,'accuracy',v_accuracy);
end;
$function$
;

CREATE OR REPLACE FUNCTION private.finalize_expired_attempts()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_id uuid;
  v_count integer := 0;
  v_total integer;
  v_dropped integer;
  v_answered integer;
  v_correct integer;
  v_incorrect integer;
  v_unanswered integer;
  v_score numeric(10,2);
  v_max numeric(10,2);
  v_accuracy numeric(7,4);
begin
  for v_id in
    select id from public.test_attempts
    where status='in_progress'
      and timer_started_at is not null
      and expires_at is not null
      and expires_at <= now()
    order by expires_at
    for update skip locked
  loop
    select
      count(*) filter(where not private.is_bonus_question(ak.evaluation_rules)),
    count(*) filter(where private.is_bonus_question(ak.evaluation_rules)),
      count(*) filter(where not private.is_bonus_question(ak.evaluation_rules) and sr.response is not null and sr.response<>'null'::jsonb and sr.response<>'""'::jsonb),
      count(*) filter(where not private.is_bonus_question(ak.evaluation_rules) and sr.response is not null and sr.response<>'null'::jsonb and sr.response<>'""'::jsonb and public.mm_response_is_correct(sr.response,ak.answer_key)),
      count(*) filter(where not private.is_bonus_question(ak.evaluation_rules) and sr.response is not null and sr.response<>'null'::jsonb and sr.response<>'""'::jsonb and not public.mm_response_is_correct(sr.response,ak.answer_key)),
      coalesce(sum(private.rule_awarded_marks(sr.response,ak.answer_key,ak.evaluation_rules,tq.marks,tq.negative_marks)),0),
      coalesce(sum(tq.marks),0)
    into v_total,v_dropped,v_answered,v_correct,v_incorrect,v_score,v_max
    from public.student_responses sr
    join public.test_questions tq on tq.id=sr.test_question_id
    join public.test_question_answer_keys ak on ak.test_question_id=tq.id
    where sr.attempt_id=v_id;

    -- v_total excludes dropped questions, which award bonus marks but do not count towards accuracy.
    v_unanswered := greatest(0,v_total-v_answered);
    v_accuracy := case when v_answered>0 then round((v_correct::numeric/v_answered)*100,2) else 0 end;

    update public.student_responses sr
    set is_correct=case
        when private.is_bonus_question(ak.evaluation_rules) then null
          when sr.response is null or sr.response='null'::jsonb or sr.response='""'::jsonb then null
          else public.mm_response_is_correct(sr.response,ak.answer_key) end,
        awarded_marks=private.rule_awarded_marks(sr.response,ak.answer_key,ak.evaluation_rules,tq.marks,tq.negative_marks)
    from public.test_questions tq
    join public.test_question_answer_keys ak on ak.test_question_id=tq.id
    where sr.attempt_id=v_id and sr.test_question_id=tq.id;

    update public.test_attempts
    set status='auto_submitted',
        submitted_at=coalesce(submitted_at,now()),
        time_taken_seconds=greatest(0,extract(epoch from (expires_at-started_at))::integer),
        questions_attempted=v_answered,dropped_count=v_dropped,
        correct_count=v_correct,
        incorrect_count=v_incorrect,
        unanswered_count=v_unanswered,
        score=v_score,
        max_score=v_max,
        accuracy=v_accuracy,
        result_published_at=case when (select t.mode='live' and t.result_visibility='manual' from public.tests t where t.id=test_attempts.test_id) then null when (select t.mode='live' and t.result_visibility='after_window' from public.tests t where t.id=test_attempts.test_id) then greatest(now(),(select t.ends_at from public.tests t where t.id=test_attempts.test_id)) else now() end
    where id=v_id and status='in_progress';

    if found then v_count := v_count+1; end if;
  end loop;
  return v_count;
end;
$function$
;

CREATE OR REPLACE FUNCTION public.finalize_one_expired_live_attempt(p_attempt_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  v_student uuid;
  v_attempt public.test_attempts%rowtype;
  v_total integer;
  v_dropped integer;
  v_answered integer;
  v_correct integer;
  v_incorrect integer;
  v_unanswered integer;
  v_score numeric(10,2);
  v_max numeric(10,2);
  v_accuracy numeric(7,4);
  v_status public.attempt_status;
begin
  select a.* into v_attempt from public.test_attempts a join public.tests t on t.id=a.test_id where a.id=p_attempt_id and a.status='in_progress' and a.attempt_number=1 and t.mode='live' and t.status='published' and t.ends_at<=now() and a.expires_at<=now() for update of a;
  if not found then return '{}'::jsonb; end if;
  v_student:=v_attempt.student_id;
  if v_attempt.status not in ('in_progress') then
    return jsonb_build_object('attempt_id',p_attempt_id,'status',v_attempt.status,'already_submitted',true);
  end if;

  select count(*) filter(where not private.is_bonus_question(ak.evaluation_rules)),
    count(*) filter(where private.is_bonus_question(ak.evaluation_rules)),
    count(*) filter(where not private.is_bonus_question(ak.evaluation_rules) and sr.response is not null and sr.response<>'null'::jsonb and sr.response<>'""'::jsonb),
    count(*) filter(where not private.is_bonus_question(ak.evaluation_rules) and sr.response is not null and sr.response<>'null'::jsonb and sr.response<>'""'::jsonb and public.mm_response_is_correct(sr.response,ak.answer_key)),
    count(*) filter(where not private.is_bonus_question(ak.evaluation_rules) and sr.response is not null and sr.response<>'null'::jsonb and sr.response<>'""'::jsonb and not public.mm_response_is_correct(sr.response,ak.answer_key)),
    coalesce(sum(private.rule_awarded_marks(sr.response,ak.answer_key,ak.evaluation_rules,tq.marks,tq.negative_marks)),0),
    coalesce(sum(tq.marks),0)
  into v_total,v_dropped,v_answered,v_correct,v_incorrect,v_score,v_max
  from public.student_responses sr
  join public.test_questions tq on tq.id=sr.test_question_id
  join public.test_question_answer_keys ak on ak.test_question_id=tq.id
  where sr.attempt_id=p_attempt_id;

  -- v_total excludes dropped questions, which award bonus marks but do not count towards accuracy.
  v_unanswered:=greatest(0,v_total-v_answered);
  v_accuracy:=case when v_answered>0 then round((v_correct::numeric/v_answered)*100,2) else 0 end;
  v_status:=case when v_attempt.expires_at is not null and v_attempt.expires_at<=now() then 'auto_submitted'::public.attempt_status else 'submitted'::public.attempt_status end;

  update public.student_responses sr
  set is_correct=case
        when private.is_bonus_question(ak.evaluation_rules) then null
        when sr.response is null or sr.response='null'::jsonb or sr.response='""'::jsonb then null
        else public.mm_response_is_correct(sr.response,ak.answer_key) end,
      awarded_marks=private.rule_awarded_marks(sr.response,ak.answer_key,ak.evaluation_rules,tq.marks,tq.negative_marks)
  from public.test_questions tq
  join public.test_question_answer_keys ak on ak.test_question_id=tq.id
  where sr.attempt_id=p_attempt_id and sr.test_question_id=tq.id;

  update public.test_attempts
  set status=v_status,submitted_at=coalesce(submitted_at,now()),
      time_taken_seconds=greatest(0,extract(epoch from (least(now(),expires_at)-coalesce(timer_started_at,started_at)))::integer),
      questions_attempted=v_answered,dropped_count=v_dropped,correct_count=v_correct,incorrect_count=v_incorrect,
      unanswered_count=v_unanswered,score=v_score,max_score=v_max,accuracy=v_accuracy,
      result_published_at=case when (select result_visibility from public.tests where id=v_attempt.test_id)='manual' then null else now() end
  where id=p_attempt_id and student_id=v_student;

  return jsonb_build_object('attempt_id',p_attempt_id,'status',v_status,'score',v_score,
    'max_score',v_max,'correct',v_correct,'incorrect',v_incorrect,'unattempted',v_unanswered,'dropped_count',v_dropped,'accuracy',v_accuracy);
end;
$function$
;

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
  if v_student is null then
    raise exception 'Authentication required' using errcode='28000';
  end if;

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
    'question_id', tq.id,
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
      'id', v_test.id,
      'title', v_test.title,
      'mode', v_test.mode,
      'show_solutions', v_solutions,
      'source_live_test_id', v_test.source_live_test_id
    ),
    'questions', v_questions,
    'history', v_history
  );
end;
$function$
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
  if v_attempt.timer_started_at is not null and (v_attempt.expires_at is null or v_attempt.expires_at<=clock_timestamp()) then raise exception 'Attempt time has expired';end if;
  if v_attempt.timer_started_at is null then
    v_now:=clock_timestamp();
    v_expiry := v_now + make_interval(secs => v_test.duration_seconds);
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
    'remaining_seconds',greatest(0,extract(epoch from (v_attempt.expires_at-now()))::integer)
  );
end;
$function$
;

CREATE OR REPLACE FUNCTION private.exam_rule_question_open(p_attempt_id uuid, p_test_question_id uuid, p_at timestamp with time zone)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 select coalesce((
 select case when coalesce(r.rule_config->>'timing_mode','combined')='combined' then true
 else exists(select 1 from jsonb_array_elements(r.rule_config->'windows') w
 where (case when r.rule_config->>'timing_mode'='per_paper' then (select b->>'paper_id' from jsonb_array_elements(t.full_length_pattern->'blocks') b where tq.position between (b->>'from')::integer and (b->>'to')::integer limit 1) else tq.section_title end)=w->>'key'
 and a.timer_started_at is not null and p_at>=a.timer_started_at+make_interval(secs=>(w->>'offset_seconds')::integer)
 and p_at<a.timer_started_at+make_interval(secs=>(w->>'offset_seconds')::integer+(w->>'seconds')::integer)) end
 from public.test_attempts a join public.tests t on t.id=a.test_id
 join public.test_questions tq on tq.test_id=t.id and tq.id=p_test_question_id join public.questions q on q.id=tq.question_id
 left join public.exam_rule_versions r on r.id=t.exam_rule_version_id where a.id=p_attempt_id
 ),false)
$function$
;
