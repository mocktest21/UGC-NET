CREATE OR REPLACE FUNCTION public.student_get_live_catalog()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_uid uuid:=question_report_private.require_student(); v_result jsonb;eid uuid:=student_workspace_private.primary_exam_id();
begin
 if v_uid is null then raise exception 'Authentication required'; end if;
 perform public.finalize_expired_live_attempts(t.id) from public.tests t where t.exam_id=eid and t.mode='live' and t.status='published' and t.ends_at<=now() and exists(select 1 from public.test_attempts a where a.test_id=t.id and a.attempt_number=1 and a.status='in_progress' and a.expires_at<=now()) and (public.is_mockmaster_admin() or public.student_context_allowed(t.exam_id,t.paper_id,t.subject_id));
 with catalog as (
 select t.id,t.title,t.description,t.starts_at,t.ends_at,t.duration_seconds,t.total_marks,p.name as paper,s.name as subject,
 (select count(*) from public.test_questions q where q.test_id=t.id) as question_count,
 (select count(distinct a.student_id) from public.test_attempts a where a.test_id=t.id) as participant_count,
 a.status::text as attempt_status,
 case when a.status='in_progress' then a.id else null end as active_attempt_id,
 case when public.student_result_released(a.id,false) then a.id else null end as result_attempt_id,
 case when public.student_result_released(a.id,false) then a.score else null end as my_score,
 rankinfo.leaderboard_rank as my_rank
 from public.tests t left join public.papers p on p.id=t.paper_id left join public.subjects s on s.id=t.subject_id
 left join lateral (select x.* from public.test_attempts x where x.test_id=t.id and x.student_id=v_uid order by x.attempt_number limit 1) a on true
 left join lateral (select r.leaderboard_rank from public.live_rank_rows(t.id) r where r.student_id=v_uid) rankinfo on true
 where t.exam_id=eid and t.mode='live' and t.status='published' and t.starts_at is not null and t.ends_at is not null
 and (public.is_mockmaster_admin() or public.student_context_allowed(t.exam_id,t.paper_id,t.subject_id))
 )
 select coalesce(jsonb_agg(to_jsonb(c) order by c.starts_at desc),'[]'::jsonb) into v_result from catalog c where c.question_count>0;
 return v_result;
end $function$;;
