
CREATE OR REPLACE FUNCTION public.finalize_one_expired_live_attempt(p_attempt_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY INVOKER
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
      result_published_at=now()
  where id=p_attempt_id and student_id=v_student;

  return jsonb_build_object('attempt_id',p_attempt_id,'status',v_status,'score',v_score,
    'max_score',v_max,'correct',v_correct,'incorrect',v_incorrect,'unattempted',v_unanswered,'accuracy',v_accuracy);
end;
$function$;
revoke all on function public.finalize_one_expired_live_attempt(uuid) from public,anon,authenticated;
create or replace function public.finalize_expired_live_attempts(p_test_id uuid)
returns void language plpgsql security invoker set search_path='' as $$
declare item record;
begin
 for item in select a.id from public.test_attempts a join public.tests t on t.id=a.test_id where a.test_id=p_test_id and a.attempt_number=1 and a.status='in_progress' and a.expires_at<=now() and t.mode='live' and t.status='published' and t.ends_at<=now() order by a.id loop
   perform public.finalize_one_expired_live_attempt(item.id);
 end loop;
end $$;
revoke all on function public.finalize_expired_live_attempts(uuid) from public,anon,authenticated;
CREATE OR REPLACE FUNCTION public.live_rank_rows(p_test_id uuid)
 RETURNS TABLE(leaderboard_rank bigint, student_id uuid, student_name text, score numeric, max_score numeric, accuracy numeric, time_taken_seconds integer, attempt_id uuid)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 select rank() over(order by a.score desc,a.accuracy desc nulls last,case when a.submitted_at is not null and a.started_at is not null then greatest(0,least(t.duration_seconds,extract(epoch from (least(a.submitted_at,coalesce(a.expires_at,a.submitted_at))-coalesce(a.timer_started_at,a.started_at)))::integer)) else a.time_taken_seconds end asc nulls last),
 a.student_id,coalesce(nullif(trim(p.full_name),''),'Student')::text,a.score,a.max_score,a.accuracy,case when a.submitted_at is not null and a.started_at is not null then greatest(0,least(t.duration_seconds,extract(epoch from (least(a.submitted_at,coalesce(a.expires_at,a.submitted_at))-coalesce(a.timer_started_at,a.started_at)))::integer)) else a.time_taken_seconds end,a.id
 from public.test_attempts a join public.tests t on t.id=a.test_id left join public.profiles p on p.id=a.student_id
 where t.id=p_test_id and t.mode='live' and t.status='published' and t.ends_at<=now()
 and a.attempt_number=1 and a.status in ('submitted','auto_submitted') and a.result_published_at<=now() and a.score is not null
 and not exists(select 1 from public.test_attempts pending where pending.test_id=t.id and pending.attempt_number=1 and (pending.status='in_progress' or (pending.status in ('submitted','auto_submitted') and (pending.result_published_at is null or pending.result_published_at>now() or pending.score is null))));
$function$;
CREATE OR REPLACE FUNCTION public.student_get_live_catalog()
 RETURNS jsonb
 LANGUAGE plpgsql
 VOLATILE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_uid uuid:=auth.uid(); v_result jsonb;
begin
 if v_uid is null then raise exception 'Authentication required'; end if;
 perform public.finalize_expired_live_attempts(t.id) from public.tests t where t.mode='live' and t.status='published' and t.ends_at<=now() and exists(select 1 from public.test_attempts a where a.test_id=t.id and a.attempt_number=1 and a.status='in_progress' and a.expires_at<=now()) and (public.is_mockmaster_admin() or exists(select 1 from public.student_exam_preferences ep where ep.student_id=v_uid and ep.exam_id=t.exam_id));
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
end $function$;
CREATE OR REPLACE FUNCTION public.student_get_live_rankings(p_test_id uuid, p_filter text DEFAULT 'top'::text, p_search text DEFAULT ''::text, p_page integer DEFAULT 0)
 RETURNS jsonb
 LANGUAGE plpgsql
 VOLATILE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
 v_uid uuid:=auth.uid(); v_test public.tests%rowtype; v_result jsonb; v_pending boolean;
begin
 if v_uid is null then raise exception 'Authentication required'; end if;
 select * into v_test from public.tests where id=p_test_id and mode='live' and status='published';
 if not found then raise exception 'Live test not found'; end if;
 if not public.is_mockmaster_admin() and not exists(select 1 from public.student_exam_preferences p where p.student_id=v_uid and p.exam_id=v_test.exam_id) then raise exception 'This test is not available for your exam profile'; end if;
 if v_test.ends_at<=now() then perform public.finalize_expired_live_attempts(p_test_id); end if;
 select exists(select 1 from public.test_attempts a where a.test_id=p_test_id and a.attempt_number=1 and (a.status='in_progress' or (a.status in ('submitted','auto_submitted') and (a.result_published_at is null or a.result_published_at>now() or a.score is null)))) into v_pending;
 if v_test.ends_at is null or v_test.ends_at>now() or v_pending then return jsonb_build_object('status','pending','title',v_test.title); end if;
 with ranked as materialized (select r.leaderboard_rank as rank,r.student_name as name,r.score,r.max_score,r.accuracy,r.time_taken_seconds,r.student_id=v_uid as is_me from public.live_rank_rows(p_test_id) r),
 mine as (select * from ranked where is_me),
 filtered as (select r.* from ranked r where case when trim(coalesce(p_search,''))<>'' then strpos(lower(r.name),lower(left(trim(p_search),100)))>0 or r.rank::text=trim(p_search)
 when p_filter='me' then r.rank between (select rank-5 from mine) and (select rank+5 from mine)
 when p_filter='top' then r.rank<=20 else true end),
 page_rows as (select * from filtered order by rank,name,is_me desc limit 20 offset greatest(0,least(coalesce(p_page,0),100000))*20),
 leaders as (select * from ranked where rank<=3 order by rank,name limit 20)
 select jsonb_build_object('status','ready','title',v_test.title,'total',(select count(*) from ranked),'highest',(select max(score) from ranked),'average',(select round(avg(score),2) from ranked),'mine',(select to_jsonb(m) from mine m),
 'percentile',(select round(100.0*(select count(*) from ranked r where r.score<=m.score)/nullif((select count(*) from ranked),0),2) from mine m),
 'top',coalesce((select jsonb_agg(to_jsonb(l) order by l.rank,l.name) from leaders l),'[]'::jsonb),
 'rows',coalesce((select jsonb_agg(to_jsonb(pr) order by pr.rank,pr.name,pr.is_me desc) from page_rows pr),'[]'::jsonb),'filtered_total',(select count(*) from filtered)) into v_result;
 return v_result;
end $function$;
