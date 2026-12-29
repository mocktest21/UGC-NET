
-- Phase 1A: ownership, result release, snapshot visibility, and protected timers.
-- Additive policies. No content, attempts, or stored objects are deleted.
create or replace function public.student_context_allowed(p_exam uuid,p_paper uuid,p_subject uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select auth.uid() is not null and exists(
 select 1 from public.student_exam_preferences ep
 join public.exams e on e.id=ep.exam_id and e.is_active and e.engine_ready
 where ep.student_id=auth.uid() and ep.exam_id=p_exam
 and (p_paper is null or exists(select 1 from public.papers p where p.id=p_paper and p.exam_id=e.id and p.is_active))
 and (p_subject is null or exists(select 1 from public.subjects s join public.papers p on p.id=s.paper_id where s.id=p_subject and s.exam_id=e.id and s.is_active and p.is_active and (p_paper is null or p.id=p_paper)
 and (not ((e.code='UGC_NET' and p.code='PAPER_2') or exists(select 1 from public.exam_full_length_patterns f where f.audience_paper_id=p.id) or exists(select 1 from public.subjects chosen where chosen.id=ep.selected_subject_id and chosen.paper_id=p.id))
 or ep.selected_subject_id=s.id)))
 )
$$;
revoke all on function public.student_context_allowed(uuid,uuid,uuid) from public,anon,authenticated;
create or replace function public.student_result_released(p_attempt_id uuid,p_require_solutions boolean default false)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.test_attempts a join public.tests t on t.id=a.test_id
 where a.id=p_attempt_id and a.student_id=auth.uid() and a.status in ('submitted','auto_submitted')
 and (not p_require_solutions or t.show_solutions)
 and (t.mode='practice' or (t.status='published' and a.result_published_at is not null and a.result_published_at<=now()
 and (t.result_visibility in ('immediate','after_submission','manual') or (t.result_visibility='after_window' and t.ends_at is not null and t.ends_at<=now())))))
$$;
revoke all on function public.student_result_released(uuid,boolean) from public,anon,authenticated;
grant execute on function public.student_result_released(uuid,boolean) to authenticated;
create or replace function public.student_attempt_row_visible(p_attempt_id uuid,p_response boolean)
returns boolean language sql stable security definer set search_path='' as $$
 select public.is_mockmaster_admin() or exists(select 1 from public.test_attempts a where a.id=p_attempt_id and a.student_id=auth.uid()
 and (a.status='in_progress' or (not p_response and a.status='abandoned') or public.student_result_released(a.id,p_response)))
$$;
revoke all on function public.student_attempt_row_visible(uuid,boolean) from public,anon,authenticated;
grant execute on function public.student_attempt_row_visible(uuid,boolean) to authenticated;
create policy "Phase1 attempt result visibility" on public.test_attempts as restrictive for select to authenticated
using (public.student_attempt_row_visible(id,false));
create policy "Phase1 response solution visibility" on public.student_responses as restrictive for select to authenticated
using (public.student_attempt_row_visible(attempt_id,true));
-- A single snapshot-scoped rule covers legacy, studio, and unified image paths.
create or replace function public.can_read_question_image_snapshot(p_path text)
returns boolean language plpgsql stable security definer set search_path='' as $$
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
 ((a.status='in_progress' and a.timer_started_at is not null and a.timer_started_at<=now() and a.expires_at>now()
 and (t.mode<>'live' or (t.status='published' and t.starts_at<=now() and t.ends_at>now())))
 or public.student_result_released(a.id,false)))
 or (v.explanation @> ref and public.student_result_released(a.id,true))
 ));
end $$;
revoke all on function public.can_read_question_image_snapshot(text) from public,anon,authenticated;
grant execute on function public.can_read_question_image_snapshot(text) to authenticated;
create policy "Phase1 all question images require snapshot access" on storage.objects as restrictive for select to authenticated
using (bucket_id<>'Question Image' or public.can_read_question_image_snapshot(name));
-- Notebook uses the version and answer snapshot from the student's own authorized attempt.
create or replace function public.student_get_personal_notebook()
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); result jsonb;
begin
 if actor is null then raise exception 'Authentication required' using errcode='28000';end if;
 with eligible as materialized (
 select tq.question_id,tq.question_version_id,tq.id tqid,sr.response,sr.is_correct,a.id attempt_id,a.submitted_at,t.title,
 public.student_result_released(a.id,true) solutions
 from public.test_attempts a join public.tests t on t.id=a.test_id
 join public.student_responses sr on sr.attempt_id=a.id join public.test_questions tq on tq.id=sr.test_question_id and tq.test_id=a.test_id
 where a.student_id=actor and public.student_result_released(a.id,false)
 ), history as (
 select question_id,count(*) filter(where response is not null and response not in ('null'::jsonb,'""'::jsonb)) attempt_count,
 count(*) filter(where is_correct) correct_count,count(*) filter(where is_correct=false) incorrect_count
 from eligible where solutions group by question_id
 ), latest_by_outcome as (
 select distinct on(question_id,is_correct) * from eligible where solutions and is_correct is not null
 order by question_id,is_correct,submitted_at desc nulls last,attempt_id desc
 ), history_rows as (
 select l.is_correct,l.submitted_at,jsonb_build_object('id',q.id,'prompt',v.prompt,'stimulus',v.stimulus,'options',v.options,'explanation',v.explanation,'correctAnswer',ak.answer_key,'subject',coalesce(s.name,'Subject not tagged'),'unit',coalesce(u.name,'Unit not tagged'),'response',l.response,'testTitle',l.title,'date',l.submitted_at,'attemptCount',h.attempt_count,'correctCount',h.correct_count,'incorrectCount',h.incorrect_count,'wrongCount',h.incorrect_count) item
 from latest_by_outcome l join history h on h.question_id=l.question_id join public.questions q on q.id=l.question_id
 join public.question_versions v on v.id=l.question_version_id join public.test_question_answer_keys ak on ak.test_question_id=l.tqid
 left join public.subjects s on s.id=q.subject_id left join public.units u on u.id=q.unit_id
 ), bookmark_rows as (
 select b.created_at,jsonb_build_object('id',q.id,'prompt',v.prompt,'stimulus',v.stimulus,'options',v.options,
 'explanation',case when e.solutions then v.explanation else null end,'correctAnswer',case when e.solutions then ak.answer_key else null end,
 'subject',coalesce(s.name,'Subject not tagged'),'unit',coalesce(u.name,'Unit not tagged')) item
 from public.bookmarks b join public.questions q on q.id=b.question_id
 join lateral(select * from eligible e where e.question_id=q.id order by e.submitted_at desc nulls last,e.attempt_id desc limit 1)e on true
 join public.question_versions v on v.id=e.question_version_id left join public.test_question_answer_keys ak on ak.test_question_id=e.tqid
 left join public.subjects s on s.id=q.subject_id left join public.units u on u.id=q.unit_id where b.student_id=actor
 )
 select jsonb_build_object('bookmarks',coalesce((select jsonb_agg(item order by created_at desc) from bookmark_rows),'[]'::jsonb),
 'correct',coalesce((select jsonb_agg(item order by submitted_at desc) from history_rows where is_correct),'[]'::jsonb),
 'incorrect',coalesce((select jsonb_agg(item order by submitted_at desc) from history_rows where not is_correct),'[]'::jsonb)) into result;
 return result;
end $$;
revoke all on function public.student_get_personal_notebook() from public,anon;
grant execute on function public.student_get_personal_notebook() to authenticated;

-- Serialize saves with submission/auto-submit; check timer at actual time after acquiring row lock.
create or replace function public.student_save_practice_response(p_attempt_id uuid,p_test_question_id uuid,p_response jsonb,p_marked_for_review boolean default false)
returns void language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); a public.test_attempts%rowtype; t public.tests%rowtype; v public.question_versions%rowtype; response_value jsonb:=p_response;
begin
 if actor is null then raise exception 'Authentication required' using errcode='28000';end if;
 select * into a from public.test_attempts where id=p_attempt_id and student_id=actor for update;
 if not found or a.status<>'in_progress' or a.timer_started_at is null or a.expires_at is null or a.expires_at<=clock_timestamp() then raise exception 'Attempt not started or expired';end if;
 select * into t from public.tests where id=a.test_id;
 if t.mode='live' and (t.status<>'published' or t.starts_at is null or t.starts_at>clock_timestamp() or t.ends_at is null or t.ends_at<=clock_timestamp()) then raise exception 'Live test outside its window';end if;
 select vv.* into v from public.test_questions tq join public.question_versions vv on vv.id=tq.question_version_id where tq.id=p_test_question_id and tq.test_id=a.test_id;
 if not found then raise exception 'Question not assigned to this attempt';end if;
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
end $$;
revoke all on function public.student_save_practice_response(uuid,uuid,jsonb,boolean) from public,anon;
grant execute on function public.student_save_practice_response(uuid,uuid,jsonb,boolean) to authenticated;

-- Protect preferences from cross-exam subjects, without blocking deletion or old history.
create or replace function public.check_student_exam_preference_context()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if not exists(select 1 from public.exams where id=new.exam_id and is_active and engine_ready) and not public.is_mockmaster_admin() then raise exception 'Exam unavailable';end if;
 if new.selected_subject_id is not null and not exists(select 1 from public.subjects s join public.papers p on p.id=s.paper_id where s.id=new.selected_subject_id and s.exam_id=new.exam_id and p.exam_id=new.exam_id and s.is_active and p.is_active) then raise exception 'Selected subject must belong to the exam';end if;
 return new;
end $$;
revoke all on function public.check_student_exam_preference_context() from public,anon,authenticated;
create trigger phase1_preference_context before insert or update of exam_id,selected_subject_id on public.student_exam_preferences for each row execute function public.check_student_exam_preference_context();
revoke execute on function public.student_get_readiness_metrics() from public,anon;
grant execute on function public.student_get_readiness_metrics() to authenticated;
revoke execute on function public.handle_new_user() from public,anon,authenticated;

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
       or (v_test.starts_at is not null and v_test.starts_at > now())
       or (v_test.ends_at is not null and v_test.ends_at <= now()) then
      raise exception 'This live test is outside its scheduled window';
    end if;
  end if;

  if v_test.status<>'published' then raise exception 'Test unavailable';end if;
  if v_attempt.timer_started_at is not null and (v_attempt.expires_at is null or v_attempt.expires_at<=clock_timestamp()) then raise exception 'Attempt time has expired';end if;
  if v_attempt.timer_started_at is null then
    v_expiry := now() + make_interval(secs => v_test.duration_seconds);
    if v_test.mode='live' and v_test.ends_at is not null then
      v_expiry := least(v_expiry,v_test.ends_at);
    end if;
    update public.test_attempts
    set timer_started_at=now(),
        started_at=now(),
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

CREATE OR REPLACE FUNCTION public.student_get_attempt_questions(p_attempt_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_student uuid:=auth.uid(); v_attempt public.test_attempts%rowtype; v_test public.tests%rowtype; v_items jsonb;
begin
  if v_student is null then raise exception 'Authentication required' using errcode='28000'; end if;
  select * into v_attempt from public.test_attempts where id=p_attempt_id and student_id=v_student;
  if not found then raise exception 'Attempt not found'; end if;
  if v_attempt.status<>'in_progress' then raise exception 'Attempt is not active'; end if;
  if v_attempt.timer_started_at is not null and v_attempt.expires_at is not null and v_attempt.expires_at<=now() then raise exception 'Attempt time has expired'; end if;
  -- Older clients prefetch all questions. Start the authoritative clock before serving content.
  perform public.student_begin_attempt(p_attempt_id);
  select * into v_attempt from public.test_attempts where id=p_attempt_id and student_id=v_student;
  select * into v_test from public.tests where id=v_attempt.test_id;
  if v_test.mode='live' and (v_test.status<>'published' or (v_test.starts_at is not null and v_test.starts_at>now()) or (v_test.ends_at is not null and v_test.ends_at<=now())) then raise exception 'This live test is outside its scheduled window'; end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'id',tq.id,'question_id',tq.question_id,'question_type',qv.question_type,'prompt',qv.prompt,'stimulus',qv.stimulus,
    'stimulus_group_id',q.stimulus_group_id,'stimulus_group_order',q.stimulus_group_order,
    'options',qv.options,'marks',tq.marks,'negative_marks',tq.negative_marks,'response',sr.response,'is_marked_for_review',sr.is_marked_for_review
  ) order by coalesce(sr.display_position,tq.position)),'[]'::jsonb) into v_items
  from public.test_questions tq join public.question_versions qv on qv.id=tq.question_version_id
  join public.questions q on q.id=tq.question_id
  join public.student_responses sr on sr.test_question_id=tq.id and sr.attempt_id=v_attempt.id
  where tq.test_id=v_attempt.test_id;
  return jsonb_build_object('attempt_id',v_attempt.id,'status',v_attempt.status,'timer_started_at',v_attempt.timer_started_at,'expires_at',v_attempt.expires_at,'title',v_test.title,'duration_seconds',v_test.duration_seconds,'questions',v_items);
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
    'answer_key', case when v_solutions then ak.answer_key else null end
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
  select count(*),
    count(*) filter(where sr.response is not null and sr.response<>'null'::jsonb and sr.response<>'""'::jsonb),
    count(*) filter(where sr.response is not null and sr.response<>'null'::jsonb and sr.response<>'""'::jsonb and public.mm_response_is_correct(sr.response,ak.answer_key)),
    count(*) filter(where sr.response is not null and sr.response<>'null'::jsonb and sr.response<>'""'::jsonb and not public.mm_response_is_correct(sr.response,ak.answer_key)),
    coalesce(sum(case
      when sr.response is null or sr.response='null'::jsonb or sr.response='""'::jsonb then 0
      when public.mm_response_is_correct(sr.response,ak.answer_key) then tq.marks
      else -tq.negative_marks end),0),
    coalesce(sum(tq.marks),0)
  into v_total,v_answered,v_correct,v_incorrect,v_score,v_max
  from public.student_responses sr
  join public.test_questions tq on tq.id=sr.test_question_id
  join public.test_question_answer_keys ak on ak.test_question_id=tq.id
  where sr.attempt_id=p_attempt_id;

  select count(*) into v_total from public.student_responses where attempt_id=p_attempt_id;
  v_unanswered:=greatest(0,v_total-v_answered);
  v_accuracy:=case when v_answered>0 then round((v_correct::numeric/v_answered)*100,2) else 0 end;
  v_status:=case when v_attempt.expires_at is not null and v_attempt.expires_at<=now() then 'auto_submitted'::public.attempt_status else 'submitted'::public.attempt_status end;

  update public.student_responses sr
  set is_correct=case
        when sr.response is null or sr.response='null'::jsonb or sr.response='""'::jsonb then null
        else public.mm_response_is_correct(sr.response,ak.answer_key) end,
      awarded_marks=case
        when sr.response is null or sr.response='null'::jsonb or sr.response='""'::jsonb then 0
        when public.mm_response_is_correct(sr.response,ak.answer_key) then tq.marks
        else -tq.negative_marks end
  from public.test_questions tq
  join public.test_question_answer_keys ak on ak.test_question_id=tq.id
  where sr.attempt_id=p_attempt_id and sr.test_question_id=tq.id;

  update public.test_attempts
  set status=v_status,submitted_at=coalesce(submitted_at,now()),
      time_taken_seconds=greatest(0,extract(epoch from (least(clock_timestamp(),coalesce(expires_at,clock_timestamp()))-coalesce(timer_started_at,started_at)))::integer),
      questions_attempted=v_answered,correct_count=v_correct,incorrect_count=v_incorrect,
      unanswered_count=v_unanswered,score=v_score,max_score=v_max,accuracy=v_accuracy,
      result_published_at=case when t.mode='live' and t.result_visibility='manual' then null when t.mode='live' and t.result_visibility='after_window' then greatest(now(),t.ends_at) else now() end
  where id=p_attempt_id and student_id=v_student;

  if t.mode='live' and not public.student_result_released(p_attempt_id,false) then return jsonb_build_object('attempt_id',p_attempt_id,'status',v_status,'result_pending',true);end if;
  return jsonb_build_object('attempt_id',p_attempt_id,'status',v_status,'score',v_score,
    'max_score',v_max,'correct',v_correct,'incorrect',v_incorrect,'unattempted',v_unanswered,'accuracy',v_accuracy);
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

  select count(*),
    count(*) filter(where sr.response is not null and sr.response<>'null'::jsonb and sr.response<>'""'::jsonb),
    count(*) filter(where sr.response is not null and sr.response<>'null'::jsonb and sr.response<>'""'::jsonb and public.mm_response_is_correct(sr.response,ak.answer_key)),
    count(*) filter(where sr.response is not null and sr.response<>'null'::jsonb and sr.response<>'""'::jsonb and not public.mm_response_is_correct(sr.response,ak.answer_key)),
    coalesce(sum(case
      when sr.response is null or sr.response='null'::jsonb or sr.response='""'::jsonb then 0
      when public.mm_response_is_correct(sr.response,ak.answer_key) then tq.marks
      else -tq.negative_marks end),0),
    coalesce(sum(tq.marks),0)
  into v_total,v_answered,v_correct,v_incorrect,v_score,v_max
  from public.student_responses sr
  join public.test_questions tq on tq.id=sr.test_question_id
  join public.test_question_answer_keys ak on ak.test_question_id=tq.id
  where sr.attempt_id=p_attempt_id;

  select count(*) into v_total from public.student_responses where attempt_id=p_attempt_id;
  v_unanswered:=greatest(0,v_total-v_answered);
  v_accuracy:=case when v_answered>0 then round((v_correct::numeric/v_answered)*100,2) else 0 end;
  v_status:=case when v_attempt.expires_at is not null and v_attempt.expires_at<=now() then 'auto_submitted'::public.attempt_status else 'submitted'::public.attempt_status end;

  update public.student_responses sr
  set is_correct=case
        when sr.response is null or sr.response='null'::jsonb or sr.response='""'::jsonb then null
        else public.mm_response_is_correct(sr.response,ak.answer_key) end,
      awarded_marks=case
        when sr.response is null or sr.response='null'::jsonb or sr.response='""'::jsonb then 0
        when public.mm_response_is_correct(sr.response,ak.answer_key) then tq.marks
        else -tq.negative_marks end
  from public.test_questions tq
  join public.test_question_answer_keys ak on ak.test_question_id=tq.id
  where sr.attempt_id=p_attempt_id and sr.test_question_id=tq.id;

  update public.test_attempts
  set status=v_status,submitted_at=coalesce(submitted_at,now()),
      time_taken_seconds=greatest(0,extract(epoch from (least(now(),expires_at)-coalesce(timer_started_at,started_at)))::integer),
      questions_attempted=v_answered,correct_count=v_correct,incorrect_count=v_incorrect,
      unanswered_count=v_unanswered,score=v_score,max_score=v_max,accuracy=v_accuracy,
      result_published_at=case when (select result_visibility from public.tests where id=v_attempt.test_id)='manual' then null else now() end
  where id=p_attempt_id and student_id=v_student;

  return jsonb_build_object('attempt_id',p_attempt_id,'status',v_status,'score',v_score,
    'max_score',v_max,'correct',v_correct,'incorrect',v_incorrect,'unattempted',v_unanswered,'accuracy',v_accuracy);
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
 perform pg_advisory_xact_lock(hashtextextended(v_student::text||':reattempt:'||v_root_test::text,0));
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
                                                                                                                                                                                                                                                                                                               'shuffled', true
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
                                                                                                                                                        'after_submission',1,v_source.shuffle_questions,v_source.shuffle_options,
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

CREATE OR REPLACE FUNCTION public.student_start_live_test(p_test_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_student uuid := auth.uid();
    v_test public.tests%rowtype;
      v_attempt_id uuid;
        v_attempt_number integer;
          v_question_count integer;
          begin
            if v_student is null then
                raise exception 'Authentication required' using errcode='28000';
                  end if;

                    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_student::text||':'||p_test_id::text,0));
    select * into v_test
                      from public.tests
                        where id=p_test_id and mode='live' and status='published'
                          for share;

                            if not found then
                                raise exception 'This live test is not available';
                                  end if;

                                    if v_test.starts_at is null or v_test.ends_at is null
                                         or now()<v_test.starts_at or now()>=v_test.ends_at then
                                             raise exception 'This test is outside its scheduled window';
                                               end if;

                                                 if not public.student_context_allowed(v_test.exam_id,v_test.paper_id,v_test.subject_id) then
                                                               raise exception 'This test is not available for your exam profile';
                                                                 end if;

                                                                   if exists (
                                                                       select 1 from public.test_attempts a
                                                                           where a.test_id=p_test_id and a.student_id=v_student and a.status='in_progress'
                                                                             ) then
                                                                                 raise exception 'You already have an active attempt for this test';
                                                                                   end if;

                                                                                     select count(*) into v_attempt_number
                                                                                       from public.test_attempts a
                                                                                         where a.test_id=p_test_id and a.student_id=v_student;

                                                                                           if v_attempt_number>=1 then
                                                                                               raise exception 'You have used all allowed attempts for this test';
                                                                                                 end if;

                                                                                                   select count(*) into v_question_count
                                                                                                     from public.test_questions tq
                                                                                                       join public.test_question_answer_keys ak on ak.test_question_id=tq.id
                                                                                                         where tq.test_id=p_test_id;

                                                                                                           if v_question_count=0 or v_question_count<>(select count(*) from public.test_questions where test_id=p_test_id) then
                                                                                                               raise exception 'This live test is missing questions or answer keys';
                                                                                                                 end if;

                                                                                                                   insert into public.test_attempts(
                                                                                                                       test_id,student_id,attempt_number,status,expires_at,max_score
                                                                                                                         ) values (
                                                                                                                             p_test_id,v_student,v_attempt_number+1,'in_progress',
                                                                                                                                 least(now()+make_interval(secs=>v_test.duration_seconds),v_test.ends_at),
                                                                                                                                     v_test.total_marks
                                                                                                                                       ) returning id into v_attempt_id;

                                                                                                                                         insert into public.student_responses(attempt_id,test_question_id)
                                                                                                                                           select v_attempt_id,tq.id
                                                                                                                                             from public.test_questions tq
                                                                                                                                               where tq.test_id=p_test_id;

                                                                                                                                                 return jsonb_build_object(
                                                                                                                                                     'test_id',p_test_id,
                                                                                                                                                         'attempt_id',v_attempt_id,
                                                                                                                                                             'duration_seconds',greatest(1,least(v_test.duration_seconds,extract(epoch from (v_test.ends_at-now()))::integer))
                                                                                                                                                               );
                                                                                                                                                               end;
                                                                                                                                                               $function$
;

CREATE OR REPLACE FUNCTION public.student_start_fixed_pyq(p_test_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare actor uuid:=auth.uid();t public.tests%rowtype;aid uuid;attempt_no integer;n integer;
begin
 if actor is null then raise exception 'Authentication required' using errcode='28000';end if;
 select * into t from public.tests where id=p_test_id and status='published' and mode='practice' and creation_type='admin' and pyq_year is not null for share;
 if not found then raise exception 'Published PYQ unavailable';end if;
 if not public.student_context_allowed(t.exam_id,t.paper_id,t.subject_id) then raise exception 'Paper unavailable for your exam profile';end if;
 perform pg_advisory_xact_lock(hashtextextended(actor::text||':pyq:'||t.id::text,0));
 select count(*) into n from public.test_questions where test_id=t.id;
 if n=0 or n>300 then raise exception 'Paper is not ready';end if;
 select id into aid from public.test_attempts where test_id=t.id and student_id=actor and status='in_progress' and (timer_started_at is null or expires_at>now()) order by attempt_number desc limit 1;
 if found then return jsonb_build_object('test_id',t.id,'attempt_id',aid,'duration_seconds',t.duration_seconds,'question_count',n);end if;
 select coalesce(max(attempt_number),0)+1 into attempt_no from public.test_attempts where test_id=t.id and student_id=actor;
 if t.max_attempts is not null and attempt_no>t.max_attempts then raise exception 'Attempt limit reached';end if;
 insert into public.test_attempts(test_id,student_id,attempt_number,status,expires_at,max_score) values(t.id,actor,attempt_no,'in_progress',now()+make_interval(secs=>t.duration_seconds),t.total_marks) returning id into aid;
 insert into public.student_responses(attempt_id,test_question_id) select aid,id from public.test_questions where test_id=t.id order by position;
 return jsonb_build_object('test_id',t.id,'attempt_id',aid,'duration_seconds',t.duration_seconds,'question_count',n);
end $function$
;

CREATE OR REPLACE FUNCTION public.student_start_practice_test(p_exam_id uuid, p_paper_id uuid, p_subject_id uuid DEFAULT NULL::uuid, p_unit_ids uuid[] DEFAULT NULL::uuid[], p_question_count integer DEFAULT 50, p_duration_seconds integer DEFAULT 3000, p_language_code text DEFAULT 'en'::text, p_source text DEFAULT 'all'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_student uuid:=auth.uid(); v_test_id uuid; v_attempt_id uuid; v_count integer; chosen uuid[];
begin
  if v_student is null then raise exception 'Authentication required' using errcode='28000'; end if;
  if p_exam_id is null or p_paper_id is null or not public.student_context_allowed(p_exam_id,p_paper_id,p_subject_id) then raise exception 'Exam, paper or subject unavailable for your profile';end if;
  if p_question_count<1 or p_question_count>300 then raise exception 'Question count must be between 1 and 300'; end if;
  if p_duration_seconds<60 or p_duration_seconds>21600 then raise exception 'Duration must be between 1 minute and 6 hours'; end if;
  if p_source not in ('all','pyq','expected') then raise exception 'Invalid question source'; end if;

  with eligible as (
    select q.id,exists(select 1 from public.student_responses sr join public.test_questions old_tq on old_tq.id=sr.test_question_id join public.test_attempts old_a on old_a.id=sr.attempt_id
        where old_a.student_id=v_student and old_a.status in ('submitted','auto_submitted') and old_tq.question_id=q.id) seen
    from public.questions q join public.question_answer_keys k on k.question_id=q.id join public.question_version_answer_keys ak on ak.question_version_id=k.current_version_id
    where q.status='approved' and q.exam_id=p_exam_id and q.paper_id=p_paper_id and public.student_context_allowed(q.exam_id,q.paper_id,q.subject_id)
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
 where q.exam_id=v_exam and q.status='approved' and public.student_context_allowed(q.exam_id,q.paper_id,q.subject_id)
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
      and a.status in ('submitted','auto_submitted') and public.student_result_released(a.id,true)
      and sr.is_correct=false
      and not exists (
        select 1
        from public.student_responses good_sr
        join public.test_attempts good_a on good_a.id=good_sr.attempt_id
        join public.test_questions good_tq on good_tq.id=good_sr.test_question_id
        where good_a.student_id=v_student
          and good_a.status in ('submitted','auto_submitted') and public.student_result_released(good_a.id,true)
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
    where q.status='approved' and public.student_context_allowed(q.exam_id,q.paper_id,q.subject_id) and not exists(select 1 from public.test_questions tq join public.tests t on t.id=tq.test_id where tq.question_id=q.id and t.mode='live' and t.status='published' and t.ends_at>now())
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
  where q.exam_id=v_exam_id and q.paper_id=v_paper_id and q.status='approved' and public.student_context_allowed(q.exam_id,q.paper_id,q.subject_id)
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

CREATE OR REPLACE FUNCTION public.student_get_analytics_v2(p_from timestamp with time zone DEFAULT NULL::timestamp with time zone, p_to timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  v_student uuid := auth.uid();
  v_subject uuid;
  v_exam uuid;
  v_result jsonb;
begin
  if v_student is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  select id into v_exam from public.exams where code = 'UGC_NET' and is_active = true limit 1;
  select selected_subject_id into v_subject
  from public.student_exam_preferences
  where student_id = v_student and exam_id = v_exam;

  with chosen_subjects as (
    select s.id, s.paper_id, p.code as paper_code, p.name as paper_name, s.name as subject_name
    from public.subjects s
    join public.papers p on p.id = s.paper_id
    where s.exam_id = v_exam and s.is_active and p.is_active
      and (p.code = 'PAPER_1' or (p.code = 'PAPER_2' and s.id = v_subject))
  ),
  completed as (
    select a.id, a.test_id, a.started_at, a.submitted_at, a.time_taken_seconds,
           a.score, a.max_score, a.correct_count, a.incorrect_count, a.unanswered_count,
           a.questions_attempted, a.status, t.title
    from public.test_attempts a
    join public.tests t on t.id = a.test_id and t.exam_id = v_exam
    where a.student_id = v_student
      and a.status in ('submitted','auto_submitted') and public.student_result_released(a.id,false)
      and (p_from is null or coalesce(a.submitted_at,a.started_at) >= p_from)
      and (p_to is null or coalesce(a.submitted_at,a.started_at) <= p_to)
  ),
  response_rows as (
    select a.id as attempt_id, a.test_id, coalesce(a.submitted_at,a.started_at) as activity_at,
           sr.id as response_id, sr.response, sr.is_correct, sr.time_spent_seconds,
           tq.question_id, q.paper_id, q.subject_id, q.unit_id, q.topic_id, q.difficulty
    from completed a
    join public.student_responses sr on sr.attempt_id = a.id
    join public.test_questions tq on tq.id = sr.test_question_id
    join public.questions q on q.id = tq.question_id
    join chosen_subjects cs on cs.id = q.subject_id and cs.paper_id = q.paper_id
    where sr.response is not null
      and sr.response <> 'null'::jsonb
      and sr.response <> '""'::jsonb
      and sr.response <> '{}'::jsonb
      and sr.response <> '[]'::jsonb
  ),
  answered as (
    select * from response_rows where is_correct is not null
  ),
  overall as (
    select
      (select count(*) from completed) as completed_tests,
      count(*) as answered_responses,
      count(*) filter (where is_correct = true) as correct_answers,
      count(*) filter (where is_correct = false) as incorrect_answers,
      (select count(distinct rr.question_id) from response_rows rr) as unique_questions_attempted,
      case when count(*) > 0 then round(100.0 * count(*) filter (where is_correct = true) / count(*),1) else null end as accuracy,
      case when count(*) filter (where time_spent_seconds is not null and time_spent_seconds > 0) > 0
        then round(avg(time_spent_seconds) filter (where time_spent_seconds is not null and time_spent_seconds > 0),1)
        else (select round(sum(a.time_taken_seconds)::numeric / nullif(sum(a.questions_attempted),0),1)
              from completed a where a.time_taken_seconds is not null and a.questions_attempted > 0)
      end as average_time_per_question
    from answered
  ),
  paper_stats as (
    select cs.paper_code, cs.paper_name, cs.subject_name,
      count(a.response_id) as attempted,
      count(a.response_id) filter(where a.is_correct = true) as correct,
      count(a.response_id) filter(where a.is_correct = false) as incorrect,
      case when count(a.response_id)>0 then round(100.0*count(a.response_id) filter(where a.is_correct=true)/count(a.response_id),1) else null end as accuracy
    from chosen_subjects cs
    left join answered a on a.subject_id=cs.id
    group by cs.paper_code,cs.paper_name,cs.subject_name
  ),
  unit_stats as (
    select u.id, u.name, u.unit_number, cs.paper_name,
      count(a.response_id) as attempted,
      count(a.response_id) filter(where a.is_correct=true) as correct,
      count(a.response_id) filter(where a.is_correct=false) as incorrect,
      case when count(a.response_id)>0 then round(100.0*count(a.response_id) filter(where a.is_correct=true)/count(a.response_id),1) else null end as accuracy
    from public.units u
    join chosen_subjects cs on cs.id=u.subject_id
    left join answered a on a.unit_id=u.id
    where u.is_active
    group by u.id,u.name,u.unit_number,u.display_order,cs.paper_name
  ),
  topic_stats as (
    select tp.id,tp.name,u.id as unit_id,u.name as unit_name,
      count(a.response_id) as attempted,
      count(a.response_id) filter(where a.is_correct=true) as correct,
      count(a.response_id) filter(where a.is_correct=false) as incorrect,
      case when count(a.response_id)>0 then round(100.0*count(a.response_id) filter(where a.is_correct=true)/count(a.response_id),1) else null end as accuracy
    from public.topics tp
    join public.units u on u.id=tp.unit_id
    join chosen_subjects cs on cs.id=u.subject_id
    left join answered a on a.topic_id=tp.id
    where tp.is_active and u.is_active
    group by tp.id,tp.name,u.id,u.name,tp.display_order
  ),
  difficulty_stats as (
    select paper_code, coalesce(difficulty::text,'unclassified') as difficulty,
      count(*) as attempted,
      count(*) filter(where is_correct=true) as correct,
      count(*) filter(where is_correct=false) as incorrect
    from (select a.*, cs.paper_code from answered a join chosen_subjects cs on cs.id=a.subject_id and cs.paper_id=a.paper_id) difficulty_answers
    group by paper_code, difficulty
  ),
  daily_stats as (
    select (activity_at at time zone 'Asia/Kolkata')::date as activity_date,
      count(distinct question_id) as questions,
      array_agg(distinct question_id::text) as question_ids
    from response_rows
    group by (activity_at at time zone 'Asia/Kolkata')::date
  ),
  attempt_list as (
    select coalesce(jsonb_agg(jsonb_build_object(
      'id',id,'title',coalesce(title,'Mock test'),'started_at',started_at,
      'submitted_at',submitted_at,'status',status,'time_taken_seconds',time_taken_seconds,
      'score',score,'max_score',max_score,'correct_count',correct_count,
      'incorrect_count',incorrect_count,'unanswered_count',unanswered_count,
      'questions_attempted',questions_attempted
    ) order by coalesce(submitted_at,started_at) desc),'[]'::jsonb) as items
    from completed
  )
  select jsonb_build_object(
    'overall',(select to_jsonb(overall) from overall),
    'papers',coalesce((select jsonb_agg(to_jsonb(paper_stats) order by paper_code) from paper_stats),'[]'::jsonb),
    'units',coalesce((select jsonb_agg(to_jsonb(unit_stats) order by paper_name,unit_number,name) from unit_stats),'[]'::jsonb),
    'topics',coalesce((select jsonb_agg(to_jsonb(topic_stats) order by unit_name,name) from topic_stats),'[]'::jsonb),
    'difficulty',coalesce((select jsonb_agg(to_jsonb(difficulty_stats) order by difficulty) from difficulty_stats),'[]'::jsonb),
    'consistency',coalesce((select jsonb_agg(to_jsonb(daily_stats) order by activity_date) from daily_stats),'[]'::jsonb),
    'attempts',(select items from attempt_list),
    'selected_subject_id',v_subject
  ) into v_result;

  return v_result;
end;
$function$
;

CREATE OR REPLACE FUNCTION public.student_get_dashboard_analytics(p_from timestamp with time zone DEFAULT NULL::timestamp with time zone, p_to timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
    declare v_student uuid:=auth.uid(); v_result jsonb;
    begin
     if v_student is null then raise exception 'Authentication required' using errcode='28000'; end if;
      with all_attempts as (
         select a.* from public.test_attempts a
            where a.student_id=v_student and a.status in ('submitted','auto_submitted') and public.student_result_released(a.id,false)
             ),
              filtered as (
                 select a.*,t.title,t.paper_id from all_attempts a
                    left join public.tests t on t.id=a.test_id
                       where (p_from is null or coalesce(a.submitted_at,a.started_at)>=p_from)
                            and (p_to is null or coalesce(a.submitted_at,a.started_at)<=p_to)
                             ),
                              all_response as (
                                 select sr.*,tq.question_id,tq.test_id
                                    from public.student_responses sr
                                       join all_attempts a on a.id=sr.attempt_id
                                          join public.test_questions tq on tq.id=sr.test_question_id
                                           ),
                                            filtered_response as (
                                               select fr.* from all_response fr join filtered f on f.id=fr.attempt_id
                                                ),
                                                 overall as (
                                                    select
                                                        (select count(*) from all_attempts) as attempts,
                                                            (select coalesce(sum(a.questions_attempted+a.unanswered_count),0) from all_attempts a) as total_questions,
                                                                (select count(distinct r.question_id) from all_response r where r.response is not null and r.response<>'null'::jsonb and r.response<>'""'::jsonb) as unique_questions,
                                                                    (select case when count(*) filter(where r.is_correct is not null)>0 then round(100.0*count(*) filter(where r.is_correct=true)/count(*) filter(where r.is_correct is not null),1) else null end from all_response r) as accuracy,
                                                                        (select round(avg(a.score/a.max_score*100),1) from all_attempts a where a.score is not null and a.max_score>0) as average_score,
                                                                            (select round(avg(r.time_spent_seconds)) from all_response r where r.response is not null and r.response<>'null'::jsonb and r.response<>'""'::jsonb) as average_time
                                                                             ),
                                                                              recent as (
                                                                                 select coalesce(jsonb_agg(jsonb_build_object(
                                                                                     'id',f.id,'test_id',f.test_id,'title',coalesce(f.title,'Mock test'),
                                                                                         'score',f.score,'max_score',f.max_score,'accuracy',f.accuracy,
                                                                                             'correct_count',f.correct_count,'incorrect_count',f.incorrect_count,
                                                                                                 'unanswered_count',f.unanswered_count,'questions_attempted',f.questions_attempted,
                                                                                                     'status',f.status,'started_at',f.started_at,'submitted_at',f.submitted_at,
                                                                                                         'time_taken_seconds',f.time_taken_seconds
                                                                                                            ) order by coalesce(f.submitted_at,f.started_at) desc),'[]'::jsonb) as rows
                                                                                                               from (select * from filtered order by coalesce(submitted_at,started_at) desc limit 20) f
                                                                                                                ),
                                                                                                                 papers as (
                                                                                                                    select coalesce(jsonb_agg(jsonb_build_object(
                                                                                                                         'id',pp.id,'name',pp.name,
                                                                                                                              'tests',(select count(*) from filtered pa where pa.paper_id=pp.id),
                                                                                                                                   'average',(select round(avg(pa.score/pa.max_score*100),1) from filtered pa where pa.paper_id=pp.id and pa.score is not null and pa.max_score>0),
                                                                                                                                        'accuracy',(select case when count(*) filter(where fr.is_correct is not null)>0 then round(100.0*count(*) filter(where fr.is_correct=true)/count(*) filter(where fr.is_correct is not null),1) else null end
                                                                                                                                               from filtered_response fr join filtered pa on pa.id=fr.attempt_id where pa.paper_id=pp.id),
                                                                                                                                                    'correct',(select count(*) from filtered_response fr join filtered pa on pa.id=fr.attempt_id where pa.paper_id=pp.id and fr.is_correct=true),
                                                                                                                                                         'incorrect',(select count(*) from filtered_response fr join filtered pa on pa.id=fr.attempt_id where pa.paper_id=pp.id and fr.is_correct=false)
                                                                                                                                                            ) order by pp.name),'[]'::jsonb) as rows
                                                                                                                                                               from public.papers pp
                                                                                                                                                                  where exists(select 1 from filtered f where f.paper_id=pp.id)
                                                                                                                                                                   ),
                                                                                                                                                                    units as (
                                                                                                                                                                       select coalesce(jsonb_agg(jsonb_build_object(
                                                                                                                                                                           'id',u.id,'name',u.name,'paperName',u.paper_name,'attempted',u.attempted,'total',u.total,
                                                                                                                                                                               'correct',u.correct,'accuracy',u.accuracy,'coverage',u.coverage
                                                                                                                                                                                  ) order by u.attempted desc,u.name),'[]'::jsonb) as rows
                                                                                                                                                                                     from (
                                                                                                                                                                                         select q.unit_id as id,coalesce(max(un.name),'Unlabelled') as name,
                                                                                                                                                                                               coalesce(string_agg(distinct pp.name,' / '),'Paper') as paper_name,
                                                                                                                                                                                                     count(distinct q.id) as total,
                                                                                                                                                                                                           count(distinct q.id) filter(where exists(
                                                                                                                                                                                                                  select 1 from filtered_response fr where fr.question_id=q.id and fr.response is not null and fr.response<>'null'::jsonb and fr.response<>'""'::jsonb
                                                                                                                                                                                                                        )) as attempted,
                                                                                                                                                                                                                              count(distinct q.id) filter(where exists(
                                                                                                                                                                                                                                     select 1 from filtered_response fr where fr.question_id=q.id and fr.is_correct=true
                                                                                                                                                                                                                                           )) as correct,
                                                                                                                                                                                                                                                 case when count(*) filter(where fr.is_correct is not null)>0 then round(100.0*count(*) filter(where fr.is_correct=true)/count(*) filter(where fr.is_correct is not null),1) else 0 end as accuracy,
                                                                                                                                                                                                                                                       case when count(distinct q.id)>0 then round(100.0*count(distinct q.id) filter(where exists(
                                                                                                                                                                                                                                                              select 1 from filtered_response fr2 where fr2.question_id=q.id and fr2.response is not null and fr2.response<>'null'::jsonb and fr2.response<>'""'::jsonb
                                                                                                                                                                                                                                                                    ))/count(distinct q.id),1) else 0 end as coverage
                                                                                                                                                                                                                                                                        from public.questions q
                                                                                                                                                                                                                                                                            join public.test_questions tq on tq.question_id=q.id
                                                                                                                                                                                                                                                                                join filtered fa on fa.test_id=tq.test_id
                                                                                                                                                                                                                                                                                    left join public.units un on un.id=q.unit_id
                                                                                                                                                                                                                                                                                        left join public.papers pp on pp.id=fa.paper_id
                                                                                                                                                                                                                                                                                            left join filtered_response fr on fr.question_id=q.id
                                                                                                                                                                                                                                                                                                where q.unit_id is not null
                                                                                                                                                                                                                                                                                                    group by q.unit_id
                                                                                                                                                                                                                                                                                                       ) u
                                                                                                                                                                                                                                                                                                        ),
                                                                                                                                                                                                                                                                                                         preferences as (
                                                                                                                                                                                                                                                                                                           select coalesce(jsonb_agg(jsonb_build_object('exam_id',p.exam_id,'selected_subject_id',p.selected_subject_id,'name',e.name)),'[]'::jsonb) as rows
                                                                                                                                                                                                                                                                                                             from public.student_exam_preferences p left join public.exams e on e.id=p.exam_id
                                                                                                                                                                                                                                                                                                               where p.student_id=v_student
                                                                                                                                                                                                                                                                                                                )
                                                                                                                                                                                                                                                                                                                 select jsonb_build_object(
                                                                                                                                                                                                                                                                                                                   'overall',(select to_jsonb(overall) from overall),
                                                                                                                                                                                                                                                                                                                     'attempts',(select rows from recent),
                                                                                                                                                                                                                                                                                                                       'papers',(select rows from papers),
                                                                                                                                                                                                                                                                                                                         'units',(select rows from units),
                                                                                                                                                                                                                                                                                                                           'exams',(select rows from preferences)
                                                                                                                                                                                                                                                                                                                            ) into v_result;
                                                                                                                                                                                                                                                                                                                             return v_result;
                                                                                                                                                                                                                                                                                                                             end;
                                                                                                                                                                                                                                                                                                                             $function$
;

CREATE OR REPLACE FUNCTION public.student_get_readiness_metrics()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_student uuid := auth.uid(); v_result jsonb;
begin
  if v_student is null then raise exception 'Authentication required' using errcode = '28000'; end if;
  with eligible_tests as (
    select t.id as test_id,t.title,count(tq.id)::integer as question_count,
      count(tq.id) filter(where p.code='PAPER_1')::integer as paper1_questions,
      count(tq.id) filter(where p.code='PAPER_2')::integer as paper2_questions,
      coalesce(sum(tq.marks),0)::numeric as max_marks
    from public.tests t
    join public.test_questions tq on tq.test_id=t.id
    join public.questions q on q.id=tq.question_id
    join public.papers p on p.id=q.paper_id
    where t.mode='practice' and t.source_reattempt_test_id is null
    group by t.id,t.title
    having count(tq.id)=150
      and count(tq.id) filter(where p.code='PAPER_1')=50
      and count(tq.id) filter(where p.code='PAPER_2')=100
      and count(tq.id) filter(where tq.marks=2)=150
      and coalesce(sum(tq.marks),0)=300
      and coalesce(sum(coalesce(tq.negative_marks,0)),0)=0
      and max(t.duration_seconds)=10800
  ),
  eligible_attempts as (
    select a.id,a.test_id,a.score,a.max_score,a.accuracy,a.correct_count,a.incorrect_count,
      a.unanswered_count,a.questions_attempted,a.status,a.started_at,a.submitted_at,
      a.time_taken_seconds,et.title,et.question_count,et.paper1_questions,et.paper2_questions,et.max_marks
    from public.test_attempts a join eligible_tests et on et.test_id=a.test_id
    where a.student_id=v_student and a.status in ('submitted','auto_submitted') and public.student_result_released(a.id,false)
      and a.score is not null and a.max_score>0
  )
  select jsonb_build_object(
    'full_length_mock_count',(select count(*) from eligible_attempts),
    'attempts',coalesce((
      select jsonb_agg(jsonb_build_object(
        'id',x.id,'test_id',x.test_id,'title',coalesce(x.title,'Full-length UGC-NET Mock'),
        'score',x.score,'max_score',x.max_score,'percentage',round(100.0*x.score/x.max_score,1),
        'accuracy',x.accuracy,'correct_count',x.correct_count,'incorrect_count',x.incorrect_count,
        'unanswered_count',x.unanswered_count,'questions_attempted',x.questions_attempted,
        'status',x.status,'submitted_at',x.submitted_at,'time_taken_seconds',x.time_taken_seconds,
        'question_count',x.question_count,'paper1_questions',x.paper1_questions,
        'paper2_questions',x.paper2_questions,'max_marks',x.max_marks
      ) order by coalesce(x.submitted_at,x.started_at) desc)
      from (select * from eligible_attempts order by coalesce(submitted_at,started_at) desc limit 20) x
    ),'[]'::jsonb)
  ) into v_result;
  return v_result;
end;
$function$
;

CREATE OR REPLACE FUNCTION public.student_get_preparation_analytics(p_from date DEFAULT NULL::date, p_to date DEFAULT NULL::date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare uid uuid:=auth.uid(); today date:=(now() at time zone 'Asia/Kolkata')::date; finish date; prior date; result jsonb;
begin
 if uid is null then raise exception 'Authentication required' using errcode='28000'; end if;
 finish:=least(coalesce(p_to,today),today);
 if p_from>finish then raise exception 'Invalid date range'; end if;
 prior:=p_from-(finish-p_from+1);
 with subjects as materialized (
 select distinct s.id,s.exam_id,s.paper_id,p.code paper_code,p.name paper_name,s.name subject_name
 from public.student_exam_preferences ep join public.exams e on e.id=ep.exam_id and e.code='UGC_NET' and e.is_active
 join public.subjects s on s.exam_id=e.id and s.is_active join public.papers p on p.id=s.paper_id and p.is_active
 where ep.student_id=uid and (p.code='PAPER_1' or (p.code='PAPER_2' and s.id=ep.selected_subject_id))
 ), attempts as materialized (
 select a.id,a.test_id,a.score,a.max_score,a.attempt_number,coalesce(a.submitted_at,a.started_at) at_time,(coalesce(a.submitted_at,a.started_at) at time zone 'Asia/Kolkata')::date activity_date,t.title,t.duration_seconds,t.source_reattempt_test_id,t.source_live_test_id,
 floor(extract(epoch from coalesce(a.timer_started_at,a.started_at))*1000)::bigint timing_start_ms,
 floor(extract(epoch from least(coalesce(a.submitted_at,a.started_at),coalesce(a.expires_at,a.submitted_at,a.started_at)))*1000)::bigint timing_end_ms
 from public.test_attempts a join public.tests t on t.id=a.test_id
 where a.student_id=uid and a.status in ('submitted','auto_submitted') and public.student_result_released(a.id,false) and a.score is not null and exists(select 1 from subjects s where s.exam_id=t.exam_id)
 and (t.mode<>'live' or (a.result_published_at<=now() and (t.result_visibility in ('immediate','after_submission') or (t.result_visibility='after_window' and t.ends_at<=now()))))
 ), responses as materialized (
 select a.id attempt_id,a.activity_date,q.id question_id,q.unit_id,q.topic_id,q.difficulty::text difficulty,s.paper_code,sr.is_correct,sr.awarded_marks,coalesce(nullif(recorded.seconds,0),nullif(sr.time_spent_seconds,0)) seconds
 from attempts a join public.student_responses sr on sr.attempt_id=a.id join public.test_questions tq on tq.id=sr.test_question_id and tq.test_id=a.test_id join public.questions q on q.id=tq.question_id join subjects s on s.id=q.subject_id and s.paper_id=q.paper_id
 left join lateral (
 select sum(least(seg.ended_ms,a.timing_end_ms)-greatest(seg.started_ms,a.timing_start_ms))/1000.0 as seconds
 from public.attempt_question_time_segments seg
 where seg.attempt_id=a.id and seg.test_question_id=tq.id and seg.started_ms<a.timing_end_ms and seg.ended_ms>a.timing_start_ms
 ) recorded on true
 where sr.is_correct is not null and sr.response is not null and sr.response not in ('null'::jsonb,'""'::jsonb,'{}'::jsonb,'[]'::jsonb)
 ), recent as materialized (select * from responses where activity_date<=finish and (p_from is null or activity_date>=p_from)),
 periods as (select 'current' period,* from recent union all select 'previous',* from responses where activity_date>=prior and activity_date<p_from),
 stats as (select period,count(*) answered,count(distinct question_id) unique_questions,count(distinct attempt_id) tests,round(100.0*count(*) filter(where is_correct)/nullif(count(*),0),1) accuracy,round(avg(seconds) filter(where seconds>0),1) avg_seconds,count(*) filter(where seconds>0) timed from periods group by period),
 approved as materialized (select q.id,q.unit_id,q.topic_id,q.subject_id,s.paper_code from public.questions q join subjects s on s.id=q.subject_id and s.paper_id=q.paper_id where q.status='approved'),
 seen as materialized (select distinct question_id from responses),
 bank as (select count(*) total,count(seen.question_id) attempted from approved left join seen on seen.question_id=approved.id),
 papers as (select s.paper_code,s.paper_name,s.subject_name,count(q.id) total,count(seen.question_id) attempted from subjects s left join approved q on q.subject_id=s.id left join seen on seen.question_id=q.id group by s.paper_code,s.paper_name,s.subject_name),
 ub as (select u.id,u.name,u.unit_number,s.paper_code,count(q.id) total,count(seen.question_id) covered from public.units u join subjects s on s.id=u.subject_id left join approved q on q.unit_id=u.id and q.subject_id=s.id left join seen on seen.question_id=q.id where u.is_active group by u.id,u.name,u.unit_number,s.paper_code),
 up as (select unit_id,count(*) answered,count(distinct question_id) unique_questions,count(*) filter(where not is_correct) incorrect,round(100.0*count(*) filter(where is_correct)/nullif(count(*),0),1) accuracy,round(avg(seconds) filter(where seconds>0),1) avg_seconds from recent group by unit_id),
 units as (select b.*,coalesce(u.answered,0) answered,coalesce(u.unique_questions,0) unique_questions,coalesce(u.incorrect,0) incorrect,u.accuracy,u.avg_seconds from ub b left join up u on u.unit_id=b.id),
 tb as (select tp.id,tp.name,tp.unit_id,count(q.id) total,count(seen.question_id) covered from public.topics tp join ub u on u.id=tp.unit_id left join approved q on q.topic_id=tp.id and q.unit_id=u.id left join seen on seen.question_id=q.id where tp.is_active group by tp.id,tp.name,tp.unit_id),
 tp_stats as (select topic_id,count(*) answered,count(distinct question_id) unique_questions,count(*) filter(where not is_correct) incorrect,round(100.0*count(*) filter(where is_correct)/nullif(count(*),0),1) accuracy from recent group by topic_id),
 topics as (select b.*,coalesce(t.answered,0) answered,coalesce(t.unique_questions,0) unique_questions,coalesce(t.incorrect,0) incorrect,t.accuracy from tb b left join tp_stats t on t.topic_id=b.id),
 difficulty as (select paper_code,coalesce(difficulty,'unclassified') difficulty,count(*) answered,count(*) filter(where not is_correct) incorrect,round(100.0*count(*) filter(where is_correct)/nullif(count(*),0),1) accuracy from recent group by paper_code,difficulty),
 timing as (select paper_code,count(*) filter(where seconds>0) timed,count(*) total,count(*) filter(where seconds>0 and seconds<=72 and is_correct) fast_correct,count(*) filter(where seconds>72 and is_correct) slow_correct,count(*) filter(where seconds>0 and seconds<=72 and not is_correct) fast_incorrect,count(*) filter(where seconds>72 and not is_correct) slow_incorrect from recent group by paper_code),
 activity as (select activity_date as activity_day,count(distinct question_id) questions,count(distinct attempt_id) tests,round(100.0*count(*) filter(where is_correct)/nullif(count(*),0),1) accuracy from responses group by activity_date),
 mock_tests as (
 select tq.test_id from public.test_questions tq join public.questions q on q.id=tq.question_id join subjects s on s.id=q.subject_id and s.paper_id=q.paper_id join public.tests t on t.id=tq.test_id
 where exists(select 1 from attempts a where a.test_id=tq.test_id and a.duration_seconds=10800 and a.source_reattempt_test_id is null and a.source_live_test_id is null) and t.total_marks=300
 group by tq.test_id having count(*)=150 and count(distinct tq.question_id)=150 and count(*) filter(where s.paper_code='PAPER_1')=50 and count(*) filter(where s.paper_code='PAPER_2')=100 and bool_and(tq.marks=2 and coalesce(tq.negative_marks,0)=0) and (select count(*) from public.test_questions z where z.test_id=tq.test_id)=150
 ), mocks as (
 select a.id,a.title,a.at_time,a.activity_date,a.score,coalesce(sum(r.awarded_marks) filter(where r.paper_code='PAPER_1'),0) paper1,coalesce(sum(r.awarded_marks) filter(where r.paper_code='PAPER_2'),0) paper2
 from attempts a join mock_tests m on m.test_id=a.test_id left join responses r on r.attempt_id=a.id where a.attempt_number=1 and a.max_score=300 group by a.id,a.title,a.at_time,a.activity_date,a.score having coalesce(sum(r.awarded_marks),0)=a.score
 ), current_mocks as (select * from mocks where activity_date<=finish and (p_from is null or activity_date>=p_from)), recent_mocks as (select * from current_mocks order by at_time desc,id limit 8)
 select jsonb_build_object(
 'current',coalesce((select to_jsonb(s) from stats s where period='current'),'{}'::jsonb),
 'previous',case when prior is not null then coalesce((select to_jsonb(s) from stats s where period='previous'),'{}'::jsonb) else null end,
 'bank',(select to_jsonb(b) from bank b),
 'papers',coalesce((select jsonb_agg(to_jsonb(b) order by paper_code) from papers b),'[]'::jsonb),
 'units',coalesce((select jsonb_agg(to_jsonb(u) order by paper_code,unit_number,name) from units u),'[]'::jsonb),
 'topics',coalesce((select jsonb_agg(to_jsonb(t) order by name) from topics t),'[]'::jsonb),
 'difficulty',coalesce((select jsonb_agg(to_jsonb(d) order by difficulty) from difficulty d),'[]'::jsonb),
 'timing',coalesce((select jsonb_agg(to_jsonb(t)) from timing t),'[]'::jsonb),
 'activity',coalesce((select jsonb_agg(to_jsonb(a) order by activity_day) from activity a),'[]'::jsonb),
 'mocks',coalesce((select jsonb_agg(to_jsonb(m) order by at_time,id) from recent_mocks m),'[]'::jsonb),
 'mock_best',(select max(score) from current_mocks),'mock_avg',(select round(avg(score),1) from current_mocks),'previous_mock_avg',(select round(avg(score),1) from mocks where activity_date>=prior and activity_date<p_from),
 'from',p_from,'to',finish,'today',today) into result;
 return result;
end $function$
;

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
 if auth.uid() is null then raise exception 'Authentication required'; end if;
 select * into a from public.test_attempts where id=p_attempt_id and student_id=auth.uid() and status in ('submitted','auto_submitted');
 if not found or not public.student_result_released(p_attempt_id,false) then raise exception 'Completed attempt not found'; end if;
 select * into t from public.tests where id=a.test_id;
 timer_start:=nullif(to_jsonb(a)->>'timer_started_at','')::timestamptz;
 if timer_start is not null and a.submitted_at is not null and a.expires_at is not null and a.expires_at>=timer_start then
   allowed:=extract(epoch from a.expires_at-timer_start);
   elapsed:=greatest(0,extract(epoch from least(a.submitted_at,a.expires_at)-timer_start));
 else
   allowed:=t.duration_seconds;
   elapsed:=a.time_taken_seconds;
 end if;
 origin_ms:=floor(extract(epoch from coalesce(timer_start,a.started_at))*1000)::bigint;
 finish_ms:=floor(extract(epoch from least(a.submitted_at,coalesce(a.expires_at,a.submitted_at)))*1000)::bigint;
 select coalesce(jsonb_agg(jsonb_build_object('question_id',tq.id,'bank_question_id',q.id,'unit_id',q.unit_id,'unit',u.name,'topic_id',q.topic_id,'topic',tp.name,'paper',p.name,'difficulty',q.difficulty) order by coalesce(sr.display_position,tq.position)),'[]'::jsonb)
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
$function$
;
