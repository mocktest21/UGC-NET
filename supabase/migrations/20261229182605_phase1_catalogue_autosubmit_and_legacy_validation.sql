
grant execute on function public.student_context_allowed(uuid,uuid,uuid) to authenticated;
create policy "Phase1 test catalogue context" on public.tests as restrictive for select to authenticated
using(public.is_mockmaster_admin() or (creation_type='generated' and created_by=auth.uid()) or public.student_context_allowed(exam_id,paper_id,subject_id)
 or exists(select 1 from public.test_attempts a where a.test_id=tests.id and a.student_id=auth.uid()));
create policy "Phase1 approved question context" on public.questions as restrictive for select to authenticated
using(public.is_mockmaster_admin() or public.student_context_allowed(exam_id,paper_id,subject_id));
revoke all privileges on table public.questions,public.question_versions,public.question_answer_keys,public.question_version_answer_keys,public.test_question_answer_keys,public.test_questions,public.test_attempts,public.student_responses,public.question_image_assets,public.student_exam_preferences,public.bookmarks,public.personal_notes,public.profiles,public.admin_audit_logs from anon;
revoke truncate,trigger,references on table public.questions,public.question_versions,public.test_questions,public.test_attempts,public.student_responses,public.question_image_assets,public.student_exam_preferences,public.bookmarks,public.personal_notes,public.profiles,public.admin_audit_logs from authenticated;
create or replace function public.student_get_live_test_overview(p_test_ids uuid[])
returns table(test_id uuid,participant_count bigint,my_score numeric,my_rank bigint,my_attempt_status text)
language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid();
begin
 if actor is null then raise exception 'Authentication required' using errcode='28000';end if;
 if coalesce(cardinality(p_test_ids),0)>300 then raise exception 'Too many test IDs';end if;
 return query
 select t.id,(select count(distinct a.student_id) from public.test_attempts a where a.test_id=t.id),
 case when public.student_result_released(mine.id,false) then mine.score else null end,
 (select r.leaderboard_rank from public.live_rank_rows(t.id) r where r.student_id=actor),
 mine.status::text
 from public.tests t
 left join lateral (select a.* from public.test_attempts a where a.test_id=t.id and a.student_id=actor order by a.attempt_number desc limit 1) mine on true
 where t.id=any(coalesce(p_test_ids,'{}'::uuid[])) and t.mode='live' and t.status='published'
 and (public.is_mockmaster_admin() or public.student_context_allowed(t.exam_id,t.paper_id,t.subject_id));
end $$;
revoke all on function public.student_get_live_test_overview(uuid[]) from public,anon;
grant execute on function public.student_get_live_test_overview(uuid[]) to authenticated;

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
      count(*),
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
    where sr.attempt_id=v_id;

    select count(*) into v_total from public.student_responses where attempt_id=v_id;
    v_unanswered := greatest(0,v_total-v_answered);
    v_accuracy := case when v_answered>0 then round((v_correct::numeric/v_answered)*100,2) else 0 end;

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
    where sr.attempt_id=v_id and sr.test_question_id=tq.id;

    update public.test_attempts
    set status='auto_submitted',
        submitted_at=coalesce(submitted_at,now()),
        time_taken_seconds=greatest(0,extract(epoch from (expires_at-started_at))::integer),
        questions_attempted=v_answered,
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

CREATE OR REPLACE FUNCTION public.student_get_live_catalog()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_uid uuid:=auth.uid(); v_result jsonb;
begin
 if v_uid is null then raise exception 'Authentication required'; end if;
 perform public.finalize_expired_live_attempts(t.id) from public.tests t where t.mode='live' and t.status='published' and t.ends_at<=now() and exists(select 1 from public.test_attempts a where a.test_id=t.id and a.attempt_number=1 and a.status='in_progress' and a.expires_at<=now()) and (public.is_mockmaster_admin() or public.student_context_allowed(t.exam_id,t.paper_id,t.subject_id));
 with catalog as (
 select t.id,t.title,t.description,t.starts_at,t.ends_at,t.duration_seconds,t.total_marks,p.name as paper,s.name as subject,
 (select count(*) from public.test_questions q where q.test_id=t.id) as question_count,
 (select count(distinct a.student_id) from public.test_attempts a where a.test_id=t.id) as participant_count,
 a.status::text as attempt_status,
 case when public.student_result_released(a.id,false) then a.id else null end as result_attempt_id,
 case when public.student_result_released(a.id,false) then a.score else null end as my_score,
 rankinfo.leaderboard_rank as my_rank
 from public.tests t left join public.papers p on p.id=t.paper_id left join public.subjects s on s.id=t.subject_id
 left join lateral (select x.* from public.test_attempts x where x.test_id=t.id and x.student_id=v_uid order by x.attempt_number limit 1) a on true
 left join lateral (select r.leaderboard_rank from public.live_rank_rows(t.id) r where r.student_id=v_uid) rankinfo on true
 where t.mode='live' and t.status='published' and t.starts_at is not null and t.ends_at is not null
 and (public.is_mockmaster_admin() or public.student_context_allowed(t.exam_id,t.paper_id,t.subject_id))
 )
 select coalesce(jsonb_agg(to_jsonb(c) order by c.starts_at desc),'[]'::jsonb) into v_result from catalog c where c.question_count>0;
 return v_result;
end $function$
;

CREATE OR REPLACE FUNCTION public.student_get_live_rankings(p_test_id uuid, p_filter text DEFAULT 'top'::text, p_search text DEFAULT ''::text, p_page integer DEFAULT 0)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
 v_uid uuid:=auth.uid(); v_test public.tests%rowtype; v_result jsonb; v_pending boolean;
begin
 if v_uid is null then raise exception 'Authentication required'; end if;
 select * into v_test from public.tests where id=p_test_id and mode='live' and status='published';
 if not found then raise exception 'Live test not found'; end if;
 if not public.is_mockmaster_admin() and not public.student_context_allowed(v_test.exam_id,v_test.paper_id,v_test.subject_id) then raise exception 'This test is not available for your exam profile'; end if;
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
end $function$
;

CREATE OR REPLACE FUNCTION public.student_get_live_test_leaderboard(p_test_id uuid)
 RETURNS TABLE(leaderboard_rank bigint, student_id uuid, student_name text, score numeric, max_score numeric)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
 if auth.uid() is null then raise exception 'Authentication required'; end if;
 if not exists(select 1 from public.tests t where t.id=p_test_id and t.mode='live' and t.status='published' and (public.is_mockmaster_admin() or public.student_context_allowed(t.exam_id,t.paper_id,t.subject_id))) then raise exception 'Live test not available'; end if;
 return query select r.leaderboard_rank,r.student_id,r.student_name,r.score,r.max_score from public.live_rank_rows(p_test_id) r order by r.leaderboard_rank,r.student_name;
end $function$
;

CREATE OR REPLACE FUNCTION public.student_get_live_test_question_counts(p_test_ids uuid[])
 RETURNS TABLE(test_id uuid, question_count bigint)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_student uuid:=auth.uid();
begin
  if v_student is null then raise exception 'Authentication required' using errcode='28000'; end if;
  return query
  select t.id,count(tq.id)
  from public.tests t
  left join public.test_questions tq on tq.test_id=t.id
  where t.id=any(coalesce(p_test_ids,'{}'::uuid[]))
    and t.mode='live' and t.status='published' and (public.is_mockmaster_admin() or public.student_context_allowed(t.exam_id,t.paper_id,t.subject_id))
  group by t.id;
end;
$function$
;

CREATE OR REPLACE FUNCTION public.student_get_syllabus_tracker()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_student uuid := auth.uid();
    v_exam uuid;
      v_selected_subject uuid;
        v_result jsonb;
        begin
          if v_student is null then
              raise exception 'Authentication required' using errcode='28000';
                end if;

                  select id into v_exam from public.exams where code='UGC_NET' and is_active=true limit 1;
                    if v_exam is null then
                        raise exception 'UGC-NET configuration is unavailable';
                          end if;

                            select selected_subject_id into v_selected_subject
                              from public.student_exam_preferences
                                where student_id=v_student and exam_id=v_exam;

                                  with chosen_subjects as (
                                      select s.id as subject_id, s.name as subject_name, p.id as paper_id,
                                                 p.code as paper_code, p.name as paper_name
                                                     from public.subjects s
                                                         join public.papers p on p.id=s.paper_id
                                                             where s.exam_id=v_exam and s.is_active=true and p.is_active=true
                                                                   and (
                                                                           (p.code='PAPER_1')
                                                                                   or (p.code='PAPER_2' and s.id=v_selected_subject)
                                                                                         )
                                                                                           ),
                                                                                             student_latest as (
                                                                                                 select distinct on (tq.question_id)
                                                                                                       tq.question_id, sr.is_correct
                                                                                                           from public.test_attempts a
                                                                                                               join public.student_responses sr on sr.attempt_id=a.id
                                                                                                                   join public.test_questions tq on tq.id=sr.test_question_id
                                                                                                                       where a.student_id=v_student and public.student_result_released(a.id,true)
                                                                                                                             and sr.response is not null
                                                                                                                                   and sr.response <> 'null'::jsonb
                                                                                                                                         and sr.response <> '""'::jsonb
                                                                                                                                               and sr.response <> '{}'::jsonb
                                                                                                                                                     and sr.response <> '[]'::jsonb
                                                                                                                                                         order by tq.question_id, sr.last_saved_at desc, a.started_at desc
                                                                                                                                                           ),
                                                                                                                                                             unit_stats as (
                                                                                                                                                                 select cs.paper_code, cs.paper_name, cs.subject_id, cs.subject_name,
                                                                                                                                                                       u.id as unit_id, u.name as unit_name, u.unit_number, u.display_order,
                                                                                                                                                                             count(q.id)::integer as total_questions,
                                                                                                                                                                                   count(q.id) filter(where sl.question_id is not null)::integer as attempted_questions,
                                                                                                                                                                                         count(q.id) filter(where sl.is_correct=true)::integer as correct_questions,
                                                                                                                                                                                               count(q.id) filter(where sl.is_correct=false)::integer as incorrect_questions
                                                                                                                                                                                                   from chosen_subjects cs
                                                                                                                                                                                                       join public.units u on u.subject_id=cs.subject_id and u.is_active=true
                                                                                                                                                                                                           left join public.questions q on q.unit_id=u.id and q.status='approved'
                                                                                                                                                                                                                 and q.exam_id=v_exam and q.paper_id=cs.paper_id and q.subject_id=cs.subject_id
                                                                                                                                                                                                                     left join student_latest sl on sl.question_id=q.id
                                                                                                                                                                                                                         group by cs.paper_code,cs.paper_name,cs.subject_id,cs.subject_name,
                                                                                                                                                                                                                               u.id,u.name,u.unit_number,u.display_order
                                                                                                                                                                                                                                 ),
                                                                                                                                                                                                                                   paper_stats as (
                                                                                                                                                                                                                                       select cs.paper_code, cs.paper_name, cs.subject_id, cs.subject_name,
                                                                                                                                                                                                                                             count(q.id)::integer as total_questions,
                                                                                                                                                                                                                                                   count(q.id) filter(where sl.question_id is not null)::integer as attempted_questions,
                                                                                                                                                                                                                                                         count(q.id) filter(where sl.is_correct=true)::integer as correct_questions,
                                                                                                                                                                                                                                                               count(q.id) filter(where sl.is_correct=false)::integer as incorrect_questions
                                                                                                                                                                                                                                                                   from chosen_subjects cs
                                                                                                                                                                                                                                                                       left join public.questions q on q.exam_id=v_exam and q.paper_id=cs.paper_id
                                                                                                                                                                                                                                                                             and q.subject_id=cs.subject_id and q.status='approved'
                                                                                                                                                                                                                                                                                 left join student_latest sl on sl.question_id=q.id
                                                                                                                                                                                                                                                                                     group by cs.paper_code,cs.paper_name,cs.subject_id,cs.subject_name
                                                                                                                                                                                                                                                                                       )
                                                                                                                                                                                                                                                                                         select jsonb_build_object(
                                                                                                                                                                                                                                                                                             'selected_subject_id',v_selected_subject,
                                                                                                                                                                                                                                                                                                 'papers',coalesce((
                                                                                                                                                                                                                                                                                                       select jsonb_agg(jsonb_build_object(
                                                                                                                                                                                                                                                                                                               'paper_code',ps.paper_code,'paper_name',ps.paper_name,
                                                                                                                                                                                                                                                                                                                       'subject_id',ps.subject_id,'subject_name',ps.subject_name,
                                                                                                                                                                                                                                                                                                                               'total_questions',ps.total_questions,
                                                                                                                                                                                                                                                                                                                                       'attempted_questions',ps.attempted_questions,
                                                                                                                                                                                                                                                                                                                                               'remaining_questions',greatest(0,ps.total_questions-ps.attempted_questions),
                                                                                                                                                                                                                                                                                                                                                       'correct_questions',ps.correct_questions,
                                                                                                                                                                                                                                                                                                                                                               'incorrect_questions',ps.incorrect_questions,
                                                                                                                                                                                                                                                                                                                                                                       'completion',case when ps.total_questions>0 then round(100.0*ps.attempted_questions/ps.total_questions,1) else 0 end,
                                                                                                                                                                                                                                                                                                                                                                               'accuracy',case when ps.attempted_questions>0 then round(100.0*ps.correct_questions/ps.attempted_questions,1) else 0 end,
                                                                                                                                                                                                                                                                                                                                                                                       'units',coalesce((
                                                                                                                                                                                                                                                                                                                                                                                                 select jsonb_agg(jsonb_build_object(
                                                                                                                                                                                                                                                                                                                                                                                                             'id',us.unit_id,'name',us.unit_name,'unit_number',us.unit_number,
                                                                                                                                                                                                                                                                                                                                                                                                                         'total_questions',us.total_questions,
                                                                                                                                                                                                                                                                                                                                                                                                                                     'attempted_questions',us.attempted_questions,
                                                                                                                                                                                                                                                                                                                                                                                                                                                 'remaining_questions',greatest(0,us.total_questions-us.attempted_questions),
                                                                                                                                                                                                                                                                                                                                                                                                                                                             'correct_questions',us.correct_questions,
                                                                                                                                                                                                                                                                                                                                                                                                                                                                         'incorrect_questions',us.incorrect_questions,
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     'completion',case when us.total_questions>0 then round(100.0*us.attempted_questions/us.total_questions,1) else 0 end,
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 'accuracy',case when us.attempted_questions>0 then round(100.0*us.correct_questions/us.attempted_questions,1) else 0 end
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           ) order by us.display_order,us.unit_number,us.unit_name)
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     from unit_stats us where us.subject_id=ps.subject_id
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             ),'[]'::jsonb)
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   ) order by case ps.paper_code when 'PAPER_1' then 1 else 2 end)
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         from paper_stats ps
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             ),'[]'::jsonb)
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               ) into v_result;

                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 return v_result;
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 end;
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 $function$
;

CREATE OR REPLACE FUNCTION public.student_get_syllabus_topic_tracker()
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  v_student uuid := auth.uid();
  v_exam uuid;
  v_subject uuid;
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
    select s.id
    from public.subjects s
    join public.papers p on p.id=s.paper_id
    where s.exam_id=v_exam and s.is_active and p.is_active
      and (p.code='PAPER_1' or (p.code='PAPER_2' and s.id=v_subject))
  ),
  topic_rows as (
    select tp.id,tp.unit_id,tp.name,tp.display_order,
      count(distinct q.id) filter(where q.status='approved') as total_questions,
      count(distinct q.id) filter(where q.status='approved' and exists(
        select 1
        from public.test_questions tq
        join public.student_responses sr on sr.test_question_id=tq.id
        join public.test_attempts a on a.id=sr.attempt_id
        where tq.question_id=q.id and a.student_id=v_student and public.student_result_released(a.id,true)
          and sr.response is not null and sr.response<>'null'::jsonb
          and sr.response<>'""'::jsonb and sr.response<>'{}'::jsonb and sr.response<>'[]'::jsonb
      )) as attempted_questions
    from public.topics tp
    join public.units u on u.id=tp.unit_id and u.is_active
    join chosen_subjects cs on cs.id=u.subject_id
    left join public.questions q on q.topic_id=tp.id
    where tp.is_active
    group by tp.id,tp.unit_id,tp.name,tp.display_order
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'id',id,'unit_id',unit_id,'name',name,
    'total_questions',total_questions,
    'attempted_questions',attempted_questions,
    'remaining_questions',greatest(0,total_questions-attempted_questions),
    'completion',case when total_questions>0 then round(100.0*attempted_questions/total_questions,1) else 0 end
  ) order by unit_id,display_order,name),'[]'::jsonb)
  into v_result from topic_rows;

  return v_result;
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
    where public.student_result_released(a.id,true) and sr.response is not null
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
 where public.student_result_released(a.id,true) and sr.is_correct is not null and sr.response is not null and sr.response not in ('null'::jsonb,'""'::jsonb,'{}'::jsonb,'[]'::jsonb)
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

CREATE OR REPLACE FUNCTION public.student_get_quick_practice_distribution(p_question_count integer DEFAULT 20)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_student uuid:=auth.uid(); v_exam uuid; v_result jsonb;
begin
 if v_student is null then raise exception 'Authentication required' using errcode='28000'; end if;
 select id into v_exam from public.exams where code='UGC_NET' and is_active=true limit 1;
 if v_exam is null then raise exception 'UGC NET is not available'; end if;
 with eligible as (
  select q.id,coalesce(p.name,'Paper') paper_name,coalesce(s.name,'Uncategorised') subject_name,
   coalesce(u.name,'Uncategorised') unit_name,
   case when q.source_type='previous_year' then 'PYQ' else 'Other' end source_name
  from public.questions q join public.papers p on p.id=q.paper_id
  left join public.subjects s on s.id=q.subject_id left join public.units u on u.id=q.unit_id
  join lateral(select v.id from public.question_versions v where v.question_id=q.id order by v.version_number desc limit 1)v on true
  join public.question_version_answer_keys ak on ak.question_version_id=v.id
  where q.exam_id=v_exam and q.status='approved' and public.student_context_allowed(q.exam_id,q.paper_id,q.subject_id)
   and not exists(select 1 from public.test_questions tq join public.tests t on t.id=tq.test_id where tq.question_id=q.id and t.mode='live' and t.status='published' and t.ends_at>now())
 ), picked as(select * from eligible order by random() limit greatest(1,least(300,p_question_count))),
 pc as(select jsonb_agg(jsonb_build_object('name',paper_name,'count',n) order by paper_name) j from(select paper_name,count(*) n from picked group by paper_name)x),
 uc as(select jsonb_agg(jsonb_build_object('name',subject_name||' · '||unit_name,'count',n) order by subject_name,unit_name) j from(select subject_name,unit_name,count(*) n from picked group by subject_name,unit_name)x),
 sc as(select jsonb_agg(jsonb_build_object('name',source_name,'count',n) order by source_name) j from(select source_name,count(*) n from picked group by source_name)x)
 select jsonb_build_object('available',(select count(*) from eligible),'selected',(select count(*) from picked),'papers',coalesce((select j from pc),'[]'::jsonb),'units',coalesce((select j from uc),'[]'::jsonb),'sources',coalesce((select j from sc),'[]'::jsonb)) into v_result;
 return v_result;
end; $function$
;

CREATE OR REPLACE FUNCTION public.student_start_preparation_drill(p_paper_code text, p_unit_id uuid DEFAULT NULL::uuid, p_difficulty text DEFAULT NULL::text, p_unattempted boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare uid uuid:=auth.uid(); eid uuid; pid uuid; sid uuid; chosen jsonb; tid uuid; aid uuid; n integer; dur integer;
begin
 if uid is null then raise exception 'Authentication required' using errcode='28000'; end if;
 if (p_unit_id is null and coalesce(p_difficulty,'') not in ('easy','moderate','hard')) or (p_unit_id is not null and p_difficulty is not null) then raise exception 'Select one unit or difficulty'; end if;
 select e.id,p.id,s.id into eid,pid,sid from public.student_exam_preferences ep join public.exams e on e.id=ep.exam_id and e.code='UGC_NET' and e.is_active join public.papers p on p.exam_id=e.id and p.code=p_paper_code and p.is_active join public.subjects s on s.paper_id=p.id and s.exam_id=e.id and s.is_active
 where ep.student_id=uid and (p.code='PAPER_1' or (p.code='PAPER_2' and s.id=ep.selected_subject_id)) and (p_unit_id is null or exists(select 1 from public.units u where u.id=p_unit_id and u.subject_id=s.id and u.is_active)) limit 1;
 if sid is null then raise exception 'Selection not available for your exam profile'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(uid::text||':preparation-drill',0));
 with pool as (
 select q.id question_id,v.id version_id,v.default_marks marks,coalesce(v.default_negative_marks,0) negative_marks,
 exists(select 1 from public.student_responses sr join public.test_questions tq on tq.id=sr.test_question_id join public.test_attempts a on a.id=sr.attempt_id join public.tests t on t.id=a.test_id
 where tq.question_id=q.id and a.student_id=uid and a.status in ('submitted','auto_submitted') and a.score is not null and sr.is_correct is not null and sr.response is not null and sr.response not in ('null'::jsonb,'""'::jsonb,'{}'::jsonb,'[]'::jsonb)
 and (t.mode<>'live' or (a.result_published_at<=now() and (t.result_visibility in ('immediate','after_submission') or (t.result_visibility='after_window' and t.ends_at<=now()))))) seen
 from public.questions q join lateral(select * from public.question_versions vv where vv.question_id=q.id order by vv.version_number desc limit 1) v on true join public.question_version_answer_keys ak on ak.question_version_id=v.id
 where q.exam_id=eid and q.paper_id=pid and q.subject_id=sid and q.status='approved' and public.student_context_allowed(q.exam_id,q.paper_id,q.subject_id) and (p_unit_id is null or q.unit_id=p_unit_id) and (p_difficulty is null or q.difficulty::text=p_difficulty)
 and not exists(select 1 from public.test_questions lq join public.tests lt on lt.id=lq.test_id where lq.question_id=q.id and lt.mode='live' and lt.status='published' and lt.ends_at>now())
 ), picked as (select public.pick_complete_question_groups(array_agg(question_id order by seen,random()),50) ids from pool where not coalesce(p_unattempted,false) or not seen)
 select coalesce(jsonb_agg(jsonb_build_object('question_id',p.question_id,'version_id',p.version_id,'marks',p.marks,'negative_marks',p.negative_marks) order by c.ord),'[]'::jsonb) into chosen from picked cross join lateral unnest(picked.ids) with ordinality c(id,ord) join pool p on p.question_id=c.id;
 n:=jsonb_array_length(chosen);if n=0 then raise exception 'No eligible questions available for this selection';end if;
 dur:=n*60;
 insert into public.tests(exam_id,paper_id,subject_id,title,description,mode,creation_type,status,duration_seconds,total_marks,created_by,published_at,shuffle_questions,shuffle_options,show_solutions)
 values(eid,pid,sid,case when p_unit_id is not null then 'Unit Drill' else initcap(p_difficulty)||' Difficulty Practice' end,'Focused practice generated from Analytics.','practice','generated','published',dur,(select sum(x.marks) from jsonb_to_recordset(chosen) x(marks numeric)),uid,now(),true,true,true) returning id into tid;
 insert into public.test_questions(test_id,question_id,question_version_id,section_title,position,marks,negative_marks,is_compulsory)
 select tid,(c.value->>'question_id')::uuid,(c.value->>'version_id')::uuid,'Focused Practice',c.ord::integer,(c.value->>'marks')::numeric,(c.value->>'negative_marks')::numeric,true from jsonb_array_elements(chosen) with ordinality c(value,ord);
 insert into public.test_question_answer_keys(test_question_id,answer_key,evaluation_rules) select tq.id,ak.answer_key,ak.evaluation_rules from public.test_questions tq join public.question_version_answer_keys ak on ak.question_version_id=tq.question_version_id where tq.test_id=tid;
 insert into public.test_attempts(test_id,student_id,attempt_number,status,expires_at,max_score) values(tid,uid,1,'in_progress',now()+make_interval(secs=>dur),(select total_marks from public.tests where id=tid)) returning id into aid;
 insert into public.student_responses(attempt_id,test_question_id) select aid,id from public.test_questions where test_id=tid;
 return jsonb_build_object('test_id',tid,'attempt_id',aid,'question_count',n,'duration_seconds',dur);
end $function$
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
where public.student_result_released(a.id,true)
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

CREATE OR REPLACE FUNCTION public.admin_create_test(p_test jsonb, p_questions jsonb, p_publish boolean DEFAULT false)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_test_id uuid;
  v_admin uuid := auth.uid();
  v_question jsonb;
  v_question_id uuid;
  v_version_id uuid;
  v_test_question_id uuid;
  v_position integer := 0;
  v_total_marks numeric(10,2) := 0;
  v_mode public.test_mode;
  v_status public.test_status := 'draft';
  v_duration integer;
  v_count integer;
begin
  if not public.is_mockmaster_admin() then
    raise exception 'Admin access required' using errcode = '42501';
  end if;
  if v_admin is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if jsonb_typeof(p_questions) <> 'array' then
    raise exception 'Questions must be supplied as an array';
  end if;
  v_count := jsonb_array_length(p_questions);
  if v_count < 1 or v_count > 300 then
    raise exception 'A test must contain between 1 and 300 questions';
  end if;
  if coalesce(trim(p_test->>'title'),'') = '' then
    raise exception 'Test title is required';
  end if;
  v_duration := coalesce(nullif(p_test->>'duration_seconds','')::integer,0);
  if v_duration < 60 or v_duration > 21600 then
    raise exception 'Duration must be between 1 minute and 6 hours';
  end if;
  if nullif(p_test->>'exam_id','') is null or not exists(select 1 from public.exams e where e.id=(p_test->>'exam_id')::uuid and e.is_active and e.engine_ready) then raise exception 'Select an active configured exam';end if;
  perform pg_advisory_xact_lock(hashtextextended('phase1:publish:'||(p_test->>'exam_id'),0));
  if nullif(p_test->>'paper_id','') is not null and not exists(select 1 from public.papers p where p.id=(p_test->>'paper_id')::uuid and p.exam_id=(p_test->>'exam_id')::uuid and p.is_active) then raise exception 'Paper does not belong to the exam';end if;
  if nullif(p_test->>'subject_id','') is not null and not exists(select 1 from public.subjects s where s.id=(p_test->>'subject_id')::uuid and s.exam_id=(p_test->>'exam_id')::uuid and s.paper_id=nullif(p_test->>'paper_id','')::uuid and s.is_active) then raise exception 'Subject does not belong to the selected paper';end if;
  v_mode := coalesce(nullif(p_test->>'mode','')::public.test_mode,'practice');
  if p_publish and v_mode='live' and (nullif(p_test->>'starts_at','') is null or nullif(p_test->>'ends_at','') is null) then
    raise exception 'Live tests require a start and end date/time before publishing';
  end if;
  if p_publish and v_mode='live' and (p_test->>'ends_at')::timestamptz <= (p_test->>'starts_at')::timestamptz then
    raise exception 'Live test end time must be after its start time';
  end if;

  insert into public.tests(
    exam_id,paper_id,subject_id,title,description,mode,creation_type,status,
    duration_seconds,total_marks,instructions,starts_at,ends_at,result_visibility,
    max_attempts,shuffle_questions,shuffle_options,show_solutions,created_by,published_at
  ) values (
    nullif(p_test->>'exam_id','')::uuid,
    nullif(p_test->>'paper_id','')::uuid,
    nullif(p_test->>'subject_id','')::uuid,
    trim(p_test->>'title'),
    nullif(trim(coalesce(p_test->>'description','')),''),
    v_mode,'admin',case when p_publish then 'published'::public.test_status else v_status end,
    v_duration,0,
    coalesce(p_test->'instructions','[]'::jsonb),
    nullif(p_test->>'starts_at','')::timestamptz,
    nullif(p_test->>'ends_at','')::timestamptz,
    coalesce(nullif(p_test->>'result_visibility',''),'after_submission'),
    nullif(p_test->>'max_attempts','')::integer,
    coalesce((p_test->>'shuffle_questions')::boolean,false),
    coalesce((p_test->>'shuffle_options')::boolean,false),
    coalesce((p_test->>'show_solutions')::boolean,true),
    v_admin,case when p_publish then now() else null end
  ) returning id into v_test_id;

  for v_question in select value from jsonb_array_elements(p_questions) loop
    v_question_id := (v_question->>'question_id')::uuid;
    v_position := v_position + 1;
    if not exists(select 1 from public.questions q where q.id=v_question_id and q.status='approved') then
      raise exception 'Only approved questions can be added to a test. Question % is not approved.',v_question_id;
    end if;
    if not exists(select 1 from public.questions q where q.id=v_question_id and q.exam_id=(p_test->>'exam_id')::uuid and (nullif(p_test->>'paper_id','') is null or q.paper_id=(p_test->>'paper_id')::uuid) and (nullif(p_test->>'subject_id','') is null or q.subject_id=(p_test->>'subject_id')::uuid)) then raise exception 'Question does not belong to the selected academic context';end if;
    if exists(select 1 from public.test_questions tq join public.tests t on t.id=tq.test_id where tq.question_id=v_question_id and t.mode='live' and t.status='published' and t.ends_at>now()) then raise exception 'Question reserved by an active/upcoming live test';end if;
    if coalesce(nullif(v_question->>'marks','')::numeric,2)<=0 or coalesce(nullif(v_question->>'negative_marks','')::numeric,0)<0 or coalesce(nullif(v_question->>'negative_marks','')::numeric,0)>coalesce(nullif(v_question->>'marks','')::numeric,2) then raise exception 'Invalid question marking';end if;
    select v.id into v_version_id
    from public.question_versions v
    join public.questions q on q.id=v.question_id
    where q.id=v_question_id
    order by v.version_number desc limit 1;
    if v_version_id is null then
      raise exception 'Question % has no saved version',v_question_id;
    end if;
    if not exists(select 1 from public.question_version_answer_keys k where k.question_version_id=v_version_id) then
      raise exception 'Question % has no answer key for its latest version',v_question_id;
    end if;
    insert into public.test_questions(test_id,question_id,question_version_id,section_title,position,marks,negative_marks,is_compulsory)
    values(
      v_test_id,v_question_id,v_version_id,
      coalesce(nullif(trim(v_question->>'section_title'),''),'General'),
      v_position,
      coalesce(nullif(v_question->>'marks','')::numeric,2),
      coalesce(nullif(v_question->>'negative_marks','')::numeric,0),
      coalesce((v_question->>'is_compulsory')::boolean,true)
    ) returning id into v_test_question_id;
    insert into public.test_question_answer_keys(test_question_id,answer_key,evaluation_rules)
    select v_test_question_id,k.answer_key,k.evaluation_rules
    from public.question_version_answer_keys k where k.question_version_id=v_version_id;
    v_total_marks := v_total_marks + coalesce(nullif(v_question->>'marks','')::numeric,2);
  end loop;

  update public.tests set total_marks=v_total_marks where id=v_test_id;
  insert into public.admin_audit_logs(admin_id,action,entity_type,entity_id,details)
  values(v_admin,case when p_publish then 'test_created_and_published' else 'test_created_draft' end,
    'test',v_test_id,jsonb_build_object('question_count',v_count,'mode',v_mode));
  return v_test_id;
end;
$function$
;

CREATE OR REPLACE FUNCTION public.admin_publish_test(p_test_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_test public.tests%rowtype;v_count integer;v_admin uuid:=auth.uid();v_import jsonb;
begin
 if v_admin is null or not public.is_mockmaster_admin() then raise exception 'Admin access required' using errcode='42501';end if;
 select * into v_test from public.tests where id=p_test_id for update;
 if not found then raise exception 'Test not found';end if;
 if v_test.status<>'draft' then raise exception 'Only draft tests can be published';end if;
 select count(*) into v_count from public.test_questions where test_id=p_test_id;
 if v_count<1 then raise exception 'Add at least one question before publishing';end if;
 perform pg_advisory_xact_lock(hashtextextended('phase1:publish:'||v_test.exam_id::text,0));
 if exists(select 1 from public.test_questions own join public.test_questions other on other.question_id=own.question_id join public.tests t on t.id=other.test_id where own.test_id=p_test_id and t.id<>p_test_id and t.mode='live' and t.status='published' and t.ends_at>now()) then raise exception 'One or more questions are reserved by an active/upcoming live test';end if;
 if exists(select 1 from public.test_questions tq join public.questions q on q.id=tq.question_id where tq.test_id=p_test_id and (q.exam_id is distinct from v_test.exam_id or (v_test.test_category<>'full_length' and ((v_test.paper_id is not null and q.paper_id<>v_test.paper_id) or (v_test.subject_id is not null and q.subject_id<>v_test.subject_id))))) then raise exception 'Test contains questions outside its academic context';end if;
 if exists(select 1 from public.test_questions tq where tq.test_id=p_test_id and (tq.marks<=0 or tq.negative_marks>tq.marks or not exists(select 1 from public.test_question_answer_keys k where k.test_question_id=tq.id))) then raise exception 'Test has invalid marks or missing answer snapshots';end if;
 if v_test.full_length_pattern is not null and not public.full_length_snapshot_ready(p_test_id) then raise exception 'Full-length draft does not match its saved pattern snapshot';end if;
 if v_test.mode='live' and (v_test.starts_at is null or v_test.ends_at is null or v_test.ends_at<=v_test.starts_at) then raise exception 'Live tests require a valid start and end date/time';end if;
 select details into v_import from public.admin_audit_logs where entity_id=p_test_id and entity_type='test' and action='test_excel_draft_created' order by id desc limit 1;
 if found then
  perform 1 from public.questions q join public.test_questions tq on tq.question_id=q.id where tq.test_id=p_test_id order by q.id for share of q;
  if exists(select 1 from public.test_questions tq join public.questions q on q.id=tq.question_id left join public.question_answer_keys k on k.question_id=q.id where tq.test_id=p_test_id and (k.current_version_id is distinct from tq.question_version_id or q.status='archived' or (q.status<>'approved' and not coalesce(v_import->'new_question_ids' @> jsonb_build_array(q.id),false)))) then raise exception 'A question was changed or withdrawn after saving. Create a fresh draft with the current versions.';end if;
  if v_test.mode='live' and v_test.ends_at<=now() then raise exception 'Live test window has already ended';end if;
  if v_test.mode='live' and exists(select 1 from public.test_questions tq join public.questions q on q.id=tq.question_id where tq.test_id=p_test_id and q.status='approved' and coalesce(v_import->'new_question_ids' @> jsonb_build_array(q.id),false)) then raise exception 'New live-test questions must stay draft or in review until the live window ends';end if;
 end if;
 update public.tests set status='published',published_at=now() where id=p_test_id;
 insert into public.admin_audit_logs(admin_id,action,entity_type,entity_id,details) values(v_admin,'test_published','test',p_test_id,jsonb_build_object('question_count',v_count));
end $function$
;

CREATE OR REPLACE FUNCTION public.admin_publish_full_length_test(p_test_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_admin uuid:=auth.uid();
  v_test public.tests%rowtype;
  v_item record;
  v_raw jsonb;
  v_stem text;
  v_options jsonb;
  v_answer jsonb;
  v_question_id uuid;
  v_version_id uuid;
  v_test_question_id uuid;
  v_existing record;
  v_added integer:=0;
  v_duplicates integer:=0;
  v_position integer:=0;
  v_marks numeric:=0;
  v_neg numeric:=0;
  v_correct text;
  v_type public.question_type;
begin
  if not public.is_mockmaster_admin() then raise exception 'Admin access required' using errcode='42501'; end if;
  select * into v_test from public.tests where id=p_test_id and test_category='full_length' for update;
  if not found then raise exception 'Full-Length Test not found'; end if;
  if v_test.status<>'draft' then raise exception 'Only draft Full-Length Tests can be published'; end if;
  if (select count(*) from public.full_length_test_items where test_id=p_test_id)<>150 then
    raise exception 'Exactly 150 uploaded questions are required';
  end if;
  if (select count(*) from public.full_length_test_items where test_id=p_test_id and paper_id=(select id from public.papers where exam_id=v_test.exam_id and code='PAPER_1' limit 1))<>50
     or (select count(*) from public.full_length_test_items where test_id=p_test_id and paper_id=(select id from public.papers where exam_id=v_test.exam_id and code='PAPER_2' limit 1))<>100 then
    raise exception 'Question split must be exactly 50 Paper 1 and 100 Paper 2';
  end if;

  for v_item in select * from public.full_length_test_items where test_id=p_test_id order by position for update loop
    v_raw:=v_item.raw_row;
    v_stem:=trim(coalesce(v_raw->>'question',''));
    v_options:=case when jsonb_typeof(v_raw->'options_json')='array' then v_raw->'options_json' else
      (select coalesce(jsonb_agg(jsonb_build_object('id',x.k,'text',x.val) order by x.ord),'[]'::jsonb)
       from (values ('A',v_raw->>'option_a',1),('B',v_raw->>'option_b',2),('C',v_raw->>'option_c',3),('D',v_raw->>'option_d',4)) x(k,val,ord)
       where nullif(trim(x.val),'') is not null) end;
    v_correct:=upper(trim(coalesce(v_raw->>'correct_answer','')));
    if jsonb_typeof(v_raw->'answer_key_json')='object' then
      v_answer:=v_raw->'answer_key_json';
    else
      v_answer:=jsonb_build_object('correct_option_id',regexp_replace(v_correct,'^[A-D][.) -]*',''));
      if v_answer->>'correct_option_id'='' then v_answer:=jsonb_build_object('correct_option_id',v_correct); end if;
    end if;
    if jsonb_array_length(v_options)<2 then raise exception 'Question row % needs at least two options',v_item.position; end if;
    if v_answer='{}'::jsonb or v_answer is null then raise exception 'Question row % has an invalid answer key',v_item.position; end if;

    select q.id,qv.id as version_id into v_existing
    from public.questions q
    join lateral (select vv.id,vv.prompt from public.question_versions vv where vv.question_id=q.id order by vv.version_number desc limit 1) qv on true
    where q.exam_id=v_test.exam_id and q.paper_id=v_item.paper_id and q.subject_id=v_item.subject_id
      and q.unit_id is not distinct from nullif(v_raw->>'unit_id','')::uuid
      and lower(regexp_replace(coalesce(qv.prompt->'stem'->>'text',''),'\s+',' ','g'))=
          lower(regexp_replace(v_stem,'\s+',' ','g'))
    order by q.created_at limit 1;

    if v_existing.id is not null then
      if exists(select 1 from public.test_questions tq join public.tests t on t.id=tq.test_id where tq.question_id=v_existing.id and t.mode='live' and t.status='published' and t.ends_at>now()) then raise exception 'Question reserved by an active/upcoming live test';end if;
      v_question_id:=v_existing.id; v_version_id:=v_existing.version_id; v_duplicates:=v_duplicates+1;
      if not exists(select 1 from public.question_version_answer_keys where question_version_id=v_version_id) then
        raise exception 'Duplicate question at row % has no saved answer key',v_item.position;
      end if;
    else
      v_type:='single_choice'::public.question_type;
      insert into public.questions(
        exam_id,paper_id,subject_id,unit_id,topic_id,question_type,difficulty,
        language_code,source_label,source_year,source_type,tags,status,created_by,updated_by
      ) values (
        v_test.exam_id,v_item.paper_id,v_item.subject_id,
        nullif(v_raw->>'unit_id','')::uuid,nullif(v_raw->>'topic_id','')::uuid,
        v_type,
        case when lower(coalesce(v_raw->>'difficulty','moderate')) in ('easy','moderate','hard')
          then lower(coalesce(v_raw->>'difficulty','moderate'))::public.difficulty_level else 'moderate'::public.difficulty_level end,
        coalesce(nullif(v_raw->>'language_code',''),'en'),
        nullif(v_raw->>'source_label',''),nullif(v_raw->>'source_year','')::integer,
        coalesce(nullif(v_raw->>'source_type',''),'admin_created'),array[]::text[],
        'approved'::public.question_status,v_admin,v_admin
      ) returning id into v_question_id;

      insert into public.question_versions(
        question_id,version_number,question_type,prompt,options,stimulus,explanation,
        default_marks,default_negative_marks,created_by
      ) values (
        v_question_id,1,v_type,
        jsonb_build_object('stem',jsonb_build_object('text',v_stem,'html',null),'instructions',coalesce(v_raw->>'question_format','single_mcq'),'assets','[]'::jsonb),
        v_options,
        case when nullif(v_raw->>'stimulus','') is not null then jsonb_build_object('text',v_raw->>'stimulus') else null end,
        case when nullif(v_raw->>'explanation','') is not null then jsonb_build_object('text',v_raw->>'explanation') else null end,
        coalesce(nullif(v_raw->>'marks','')::numeric,2),
        coalesce(nullif(v_raw->>'negative_marks','')::numeric,0),v_admin
      ) returning id into v_version_id;
      insert into public.question_version_answer_keys(question_version_id,answer_key,evaluation_rules)
      values(v_version_id,v_answer,'{}'::jsonb);
      insert into public.question_answer_keys(question_id,current_version_id,answer_key,evaluation_rules,updated_by)
      values(v_question_id,v_version_id,v_answer,'{}'::jsonb,v_admin);
      v_added:=v_added+1;
    end if;

    v_position:=v_position+1;
    v_marks:=coalesce(nullif(v_raw->>'marks','')::numeric,2);
    v_neg:=coalesce(nullif(v_raw->>'negative_marks','')::numeric,0);
    insert into public.test_questions(test_id,question_id,question_version_id,section_title,position,marks,negative_marks,is_compulsory)
    values(p_test_id,v_question_id,v_version_id,
      case when v_item.paper_id=(select id from public.papers where exam_id=v_test.exam_id and code='PAPER_1' limit 1) then 'Paper 1' else 'Paper 2' end,
      v_position,v_marks,v_neg,true)
    returning id into v_test_question_id;
    insert into public.test_question_answer_keys(test_question_id,answer_key,evaluation_rules)
    select v_test_question_id,answer_key,evaluation_rules from public.question_version_answer_keys where question_version_id=v_version_id;
  end loop;

  update public.tests set status='published',published_at=now(),
    total_marks=(select coalesce(sum(marks),0) from public.test_questions where test_id=p_test_id)
  where id=p_test_id;
  insert into public.admin_audit_logs(admin_id,action,entity_type,entity_id,details)
  values(v_admin,'full_length_test_published','test',p_test_id,jsonb_build_object('question_count',150,'new_questions',v_added,'duplicates_reused',v_duplicates));
  return jsonb_build_object('test_id',p_test_id,'question_count',150,'added_to_question_bank',v_added,'duplicates_reused',v_duplicates);
end;
$function$
;
