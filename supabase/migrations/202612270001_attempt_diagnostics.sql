-- Diagnostic report: independent, best-effort telemetry. Never used for grading.
begin;
create table if not exists public.attempt_question_time_segments (
 attempt_id uuid not null references public.test_attempts(id) on delete cascade,
 segment_id uuid not null,
 test_question_id uuid not null references public.test_questions(id) on delete restrict,
 started_ms bigint not null,
 ended_ms bigint not null,
 primary key (attempt_id, segment_id),
 check (ended_ms > started_ms),
 check (ended_ms-started_ms <= 60000)
);
create index if not exists attempt_question_time_segments_order on public.attempt_question_time_segments(attempt_id,started_ms);
alter table public.attempt_question_time_segments enable row level security;
revoke all on public.attempt_question_time_segments from public, anon, authenticated;

create or replace function public.student_record_attempt_timing(p_attempt_id uuid,p_segments jsonb)
returns integer language plpgsql security definer set search_path='' as $$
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
 if a.status<>'in_progress' or a.expires_at is null then return 0; end if;
 first_ms:=floor(extract(epoch from coalesce(nullif(to_jsonb(a)->>'timer_started_at','')::timestamptz,a.started_at))*1000)::bigint;
 last_ms:=floor(extract(epoch from least(clock_timestamp(),a.expires_at))*1000)::bigint;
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
$$;
revoke all on function public.student_record_attempt_timing(uuid,jsonb) from public,anon;
grant execute on function public.student_record_attempt_timing(uuid,jsonb) to authenticated;

create or replace function public.student_get_attempt_diagnostics(p_attempt_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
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
 if not found then raise exception 'Completed attempt not found'; end if;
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
 select coalesce(jsonb_agg(jsonb_build_object('question_id',tq.id,'bank_question_id',q.id,'unit_id',q.unit_id,'unit',u.name,'topic_id',q.topic_id,'topic',tp.name,'paper',p.name,'difficulty',q.difficulty) order by tq.position),'[]'::jsonb)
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
$$;
revoke all on function public.student_get_attempt_diagnostics(uuid) from public,anon;
grant execute on function public.student_get_attempt_diagnostics(uuid) to authenticated;

create or replace function public.student_get_attempt_result(p_attempt_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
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
  -- Do not expose answer keys or explanations for restricted solutions.
  v_solutions := coalesce(v_test.show_solutions,false) and
    (v_test.mode = 'practice' or v_test.result_visibility in ('immediate','after_submission')
      or (v_test.result_visibility = 'after_window' and v_test.ends_at is not null and v_test.ends_at <= now()));
  v_root_test := coalesce(v_test.source_reattempt_test_id, v_test.source_live_test_id, v_test.id);

  select coalesce(jsonb_agg(jsonb_build_object(
    'question_id', tq.id,
    'position', tq.position,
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
  ) order by tq.position), '[]'::jsonb)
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
$$;


revoke all on function public.student_get_attempt_result(uuid) from public,anon;
grant execute on function public.student_get_attempt_result(uuid) to authenticated;
notify pgrst,'reload schema';
commit;
