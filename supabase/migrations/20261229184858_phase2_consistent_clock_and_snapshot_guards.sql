CREATE OR REPLACE FUNCTION public.student_get_attempt_questions(p_attempt_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_student uuid:=auth.uid(); v_attempt public.test_attempts%rowtype; v_test public.tests%rowtype; v_items jsonb; v_now timestamptz;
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
  v_now:=clock_timestamp();
  select coalesce(jsonb_agg(jsonb_build_object(
    'id',tq.id,'question_id',tq.question_id,'question_type',qv.question_type,'prompt',qv.prompt,'stimulus',qv.stimulus,
    'stimulus_group_id',q.stimulus_group_id,'stimulus_group_order',q.stimulus_group_order,
    'options',qv.options,'marks',tq.marks,'negative_marks',tq.negative_marks,'response',sr.response,'is_marked_for_review',sr.is_marked_for_review
  ) order by coalesce(sr.display_position,tq.position)),'[]'::jsonb) into v_items
  from public.test_questions tq join public.question_versions qv on qv.id=tq.question_version_id
  join public.questions q on q.id=tq.question_id
  join public.student_responses sr on sr.test_question_id=tq.id and sr.attempt_id=v_attempt.id
  where tq.test_id=v_attempt.test_id and private.exam_rule_question_open(v_attempt.id,tq.id,v_now);
  return jsonb_build_object('attempt_id',v_attempt.id,'status',v_attempt.status,'timer_started_at',v_attempt.timer_started_at,'expires_at',v_attempt.expires_at,'title',v_test.title,'duration_seconds',v_test.duration_seconds,'exam_clock',private.exam_rule_clock(v_attempt.id,v_now),'questions',v_items);
end;
$function$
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
 ((a.status='in_progress' and a.timer_started_at is not null and a.timer_started_at<=clock_timestamp() and a.expires_at>clock_timestamp()
 and private.exam_rule_question_open(a.id,tq.id,clock_timestamp())
 and (t.mode<>'live' or (t.status='published' and t.starts_at<=now() and t.ends_at>now())))
 or public.student_result_released(a.id,false)))
 or (v.explanation @> ref and public.student_result_released(a.id,true))
 ));
end $function$
;
CREATE OR REPLACE FUNCTION public.student_get_personal_notebook()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
 'explanation',case when e.solutions then v.explanation else null end,'correctAnswer',case when e.solutions and not private.is_bonus_question(ak.evaluation_rules) then ak.answer_key else null end,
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
end $function$
;

create or replace function private.protect_published_exam_rule()
returns trigger language plpgsql set search_path='' as $$
begin
 if old.status<>'draft' and new.exam_rule_version_id is distinct from old.exam_rule_version_id then raise exception 'Rules must be attached before publication';end if;
 if old.exam_rule_version_id is not null and old.status<>'draft' and (
 new.full_length_pattern is distinct from old.full_length_pattern or new.duration_seconds is distinct from old.duration_seconds
 or new.total_marks is distinct from old.total_marks or new.max_attempts is distinct from old.max_attempts or new.show_solutions is distinct from old.show_solutions
 or new.exam_id is distinct from old.exam_id or new.paper_id is distinct from old.paper_id or new.subject_id is distinct from old.subject_id
 or new.mode is distinct from old.mode or new.test_category is distinct from old.test_category
 ) then raise exception 'Published exam rules and marking snapshot are immutable';end if;
 return new;
end $$;
revoke all on function private.protect_published_exam_rule() from public,anon,authenticated;
