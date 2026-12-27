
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

                                                 if not exists (
                                                     select 1 from public.student_exam_preferences p
                                                         where p.student_id=v_student and p.exam_id=v_test.exam_id
                                                           ) then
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
  if v_test.mode='live' and (v_attempt.result_published_at is null or v_attempt.result_published_at>now() or v_test.result_visibility='after_window' and (v_test.ends_at is null or v_test.ends_at>now())) then
    raise exception 'Result awaited — your result will appear once released';
  end if;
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
$function$;
create or replace function public.student_get_live_catalog()
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v_uid uuid:=auth.uid(); v_result jsonb;
begin
 if v_uid is null then raise exception 'Authentication required'; end if;
 with catalog as (
 select t.id,t.title,t.description,t.starts_at,t.ends_at,t.duration_seconds,t.total_marks,p.name as paper,s.name as subject,
 (select count(*) from public.test_questions q where q.test_id=t.id) as question_count,
 (select count(distinct a.student_id) from public.test_attempts a where a.test_id=t.id) as participant_count,
 a.status::text as attempt_status,
 case when a.status in ('submitted','auto_submitted') and a.result_published_at<=now() and (t.result_visibility in ('immediate','after_submission') or t.result_visibility='after_window' and t.ends_at<=now()) then a.id else null end as result_attempt_id,
 case when a.status in ('submitted','auto_submitted') and a.result_published_at<=now() and (t.result_visibility in ('immediate','after_submission') or t.result_visibility='after_window' and t.ends_at<=now()) then a.score else null end as my_score,
 rankinfo.leaderboard_rank as my_rank
 from public.tests t left join public.papers p on p.id=t.paper_id left join public.subjects s on s.id=t.subject_id
 left join lateral (select x.* from public.test_attempts x where x.test_id=t.id and x.student_id=v_uid order by x.attempt_number limit 1) a on true
 left join lateral (select r.leaderboard_rank from public.live_rank_rows(t.id) r where r.student_id=v_uid) rankinfo on true
 where t.mode='live' and t.status='published' and t.starts_at is not null and t.ends_at is not null
 and (public.is_mockmaster_admin() or exists(select 1 from public.student_exam_preferences ep where ep.student_id=v_uid and ep.exam_id=t.exam_id))
 )
 select coalesce(jsonb_agg(to_jsonb(c) order by c.starts_at desc),'[]'::jsonb) into v_result from catalog c where c.question_count>0;
 return v_result;
end $$;
revoke all on function public.student_get_live_catalog() from public,anon;
grant execute on function public.student_get_live_catalog() to authenticated;
