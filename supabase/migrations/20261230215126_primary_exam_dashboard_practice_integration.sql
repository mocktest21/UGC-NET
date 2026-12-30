create or replace function student_workspace_private.primary_exam_id()
returns uuid language sql stable security definer set search_path='' as $$
 select e.id from public.student_exam_preferences x join public.exams e on e.id=x.exam_id left join student_workspace_private.primary_exams p on p.student_id=x.student_id and p.exam_id=x.exam_id where x.student_id=auth.uid() and e.is_active and e.engine_ready order by (p.exam_id is not null) desc,x.created_at,e.display_order,e.id limit 1
$$;
revoke all on function student_workspace_private.primary_exam_id() from public,anon,authenticated;
create or replace function public.student_primary_practice_context()
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare actor uuid:=question_report_private.require_student();eid uuid:=student_workspace_private.primary_exam_id();w jsonb;primary_row jsonb;
begin
 if eid is null then raise exception 'Choose an available primary exam' using errcode='22023';end if;
 w:=public.student_exam_workspace();
 select x into primary_row from jsonb_array_elements(w->'exams') x where x->>'id'=eid::text;
 return primary_row||jsonb_build_object('papers',coalesce((select jsonb_agg(p||jsonb_build_object('subjects',coalesce((select jsonb_agg(s) from jsonb_array_elements(p->'subjects') s where public.student_context_allowed(eid,(p->>'id')::uuid,(s->>'id')::uuid)),'[]'::jsonb))) from jsonb_array_elements(primary_row->'papers') p where public.student_context_allowed(eid,(p->>'id')::uuid,null)),'[]'::jsonb));
end $$;
revoke all on function public.student_primary_practice_context() from public,anon,authenticated;
grant execute on function public.student_primary_practice_context() to authenticated;
create table student_workspace_private.daily_targets(student_id uuid not null,exam_id uuid not null,daily_question_target integer not null check(daily_question_target between 0 and 1000),daily_mock_target integer not null check(daily_mock_target between 0 and 1000),updated_at timestamptz not null default now(),primary key(student_id,exam_id),foreign key(student_id,exam_id) references public.student_exam_preferences(student_id,exam_id) on delete cascade);
alter table student_workspace_private.daily_targets enable row level security;
revoke all on student_workspace_private.daily_targets from public,anon,authenticated;
create or replace function public.student_workspace_goal(p_exam_id uuid,p_questions integer default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=question_report_private.require_student();eid uuid:=student_workspace_private.primary_exam_id();q integer;m integer;
begin
 if eid is null or p_exam_id is distinct from eid then raise exception 'Primary exam changed; refresh' using errcode='22023';end if;
 select d.daily_question_target,d.daily_mock_target into q,m from student_workspace_private.daily_targets d where d.student_id=actor and d.exam_id=eid;
 if not found and exists(select 1 from public.exams e where e.id=eid and e.code='UGC_NET') then select d.daily_question_target,d.daily_mock_target into q,m from public.student_daily_targets d where d.student_id=actor;end if;
 q:=coalesce(q,50);m:=coalesce(m,1);
 if p_questions is not null then
 if p_questions not between 0 and 1000 then raise exception 'Invalid daily goal' using errcode='22023';end if;
 q:=p_questions;insert into student_workspace_private.daily_targets(student_id,exam_id,daily_question_target,daily_mock_target) values(actor,eid,q,m) on conflict(student_id,exam_id) do update set daily_question_target=excluded.daily_question_target,updated_at=now();
 end if;
 return jsonb_build_object('daily_question_target',q,'daily_mock_target',m);
end $$;
revoke all on function public.student_workspace_goal(uuid,integer) from public,anon,authenticated;
grant execute on function public.student_workspace_goal(uuid,integer) to authenticated;
create or replace function public.student_workspace_revision_counts(p_exam_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=question_report_private.require_student();eid uuid:=student_workspace_private.primary_exam_id();n jsonb;bad jsonb;marks jsonb;
begin
 if eid is null or eid is distinct from p_exam_id then raise exception 'Primary exam changed; refresh' using errcode='22023';end if;
 n:=public.student_get_personal_notebook();
 select coalesce(jsonb_agg(x),'[]'::jsonb) into bad from jsonb_array_elements(n->'incorrect') x join public.questions q on q.id=(x->>'id')::uuid where q.exam_id=eid and public.student_context_allowed(eid,q.paper_id,q.subject_id);
 select coalesce(jsonb_agg(x),'[]'::jsonb) into marks from jsonb_array_elements(n->'bookmarks') x join public.questions q on q.id=(x->>'id')::uuid where q.exam_id=eid and public.student_context_allowed(eid,q.paper_id,q.subject_id);
 return jsonb_build_object('incorrect',jsonb_array_length(bad),'bookmarks',jsonb_array_length(marks),'eligible',(select count(*) from (select x->>'id' id from jsonb_array_elements(bad) x where coalesce((x->>'correctCount')::integer,0)=0 union select x->>'id' from jsonb_array_elements(marks) x) eligible));
end $$;
revoke all on function public.student_workspace_revision_counts(uuid) from public,anon,authenticated;
grant execute on function public.student_workspace_revision_counts(uuid) to authenticated;
create or replace function public.student_start_workspace_practice(p_exam_id uuid,p_stage_id uuid,p_kind text,p_request_id uuid,p_unit_id uuid default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=question_report_private.require_student();eid uuid:=student_workspace_private.primary_exam_id();stid uuid:=p_stage_id;pid uuid;request jsonb;
begin
 if eid is null or eid is distinct from p_exam_id then raise exception 'Primary exam changed; refresh' using errcode='22023';end if;
 if p_kind not in ('ten','twenty','smart','focus') or p_request_id is null then raise exception 'Invalid practice request';end if;
 if p_kind='focus' then
 select p.stage_id,p.id into stid,pid from public.units u join public.subjects s on s.id=u.subject_id join public.papers p on p.id=s.paper_id where u.id=p_unit_id and u.is_active and p.exam_id=eid and public.student_context_allowed(eid,p.id,s.id);
 if not found then raise exception 'Unit unavailable in primary exam';end if;
 elsif p_unit_id is not null then raise exception 'Unexpected unit';end if;
 if stid is null or not exists(select 1 from public.exam_stages s where s.id=stid and s.exam_id=eid) then raise exception 'Select a stage for your primary exam';end if;
 request:=jsonb_build_object('request_id',p_request_id,'mode',case p_kind when 'smart' then 'smart_quiz' when 'focus' then 'custom_test' else 'quick_practice' end,'exam_id',eid,'stage_id',stid);
 if p_kind in ('ten','twenty') then request:=request||jsonb_build_object('question_count',case p_kind when 'ten' then 10 else 20 end);elsif p_kind='focus' then request:=request||jsonb_build_object('paper_ids',jsonb_build_array(pid),'unit_ids',jsonb_build_array(p_unit_id),'question_count',50,'duration_seconds',3000);end if;
 return public.student_start_assessment(request);
end $$;
revoke all on function public.student_start_workspace_practice(uuid,uuid,text,uuid,uuid) from public,anon,authenticated;
grant execute on function public.student_start_workspace_practice(uuid,uuid,text,uuid,uuid) to authenticated;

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

  v_exam:=(public.student_exam_workspace()->>'primary_exam_id')::uuid;
  if v_exam is null then raise exception 'Primary exam unavailable'; end if;
  select selected_subject_id into v_subject
  from public.student_exam_preferences
  where student_id = v_student and exam_id = v_exam;

  with chosen_subjects as (
    select s.id, s.paper_id, p.code as paper_code, p.name as paper_name, s.name as subject_name
    from public.subjects s
    join public.papers p on p.id = s.paper_id
    where s.exam_id = v_exam and s.is_active and p.is_active
      and public.student_context_allowed(v_exam,p.id,s.id)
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

                  v_exam:=student_workspace_private.primary_exam_id();
                    if v_exam is null then
                        raise exception 'Primary exam configuration is unavailable';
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
                                                                   and public.student_context_allowed(v_exam,p.id,s.id)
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
end $function$
;
CREATE OR REPLACE FUNCTION public.student_workspace_quick_preview(p_exam_id uuid,p_stage_id uuid,p_question_count integer DEFAULT 20)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_student uuid:=auth.uid(); v_exam uuid; v_stage uuid; v_result jsonb;
begin
 if v_student is null then raise exception 'Authentication required' using errcode='28000'; end if;
 perform question_report_private.require_student(); v_exam:=student_workspace_private.primary_exam_id();v_stage:=p_stage_id; if v_exam is null or v_exam is distinct from p_exam_id or not exists(select 1 from public.exam_stages where id=v_stage and exam_id=v_exam) then raise exception 'Select a stage in the primary exam';end if;
 with eligible as (
  select q.id,coalesce(p.name,'Paper') paper_name,coalesce(s.name,'Uncategorised') subject_name,
   coalesce(u.name,'Uncategorised') unit_name,
   case when q.source_type='previous_year' then 'PYQ' else 'Other' end source_name
  from public.questions q join public.papers p on p.id=q.paper_id
  left join public.subjects s on s.id=q.subject_id left join public.units u on u.id=q.unit_id
  join lateral(select v.id from public.question_versions v where v.question_id=q.id order by v.version_number desc limit 1)v on true
  join public.question_version_answer_keys ak on ak.question_version_id=v.id
  where q.exam_id=v_exam and p.stage_id=v_stage and q.status='approved' and q.question_type='single_choice' and public.student_context_allowed(q.exam_id,q.paper_id,q.subject_id)
   and not private.assessment_question_reserved(q.id)
 ), picked as(select * from eligible where id=any(public.pick_complete_question_groups((select array_agg(id order by random()) from eligible),greatest(1,least(300,coalesce(p_question_count,20)))))),
 pc as(select jsonb_agg(jsonb_build_object('name',paper_name,'count',n) order by paper_name) j from(select paper_name,count(*) n from picked group by paper_name)x),
 uc as(select jsonb_agg(jsonb_build_object('name',subject_name||' · '||unit_name,'count',n) order by subject_name,unit_name) j from(select subject_name,unit_name,count(*) n from picked group by subject_name,unit_name)x),
 sc as(select jsonb_agg(jsonb_build_object('name',source_name,'count',n) order by source_name) j from(select source_name,count(*) n from picked group by source_name)x)
 select jsonb_build_object('available',(select count(*) from eligible),'selected',(select count(*) from picked),'papers',coalesce((select j from pc),'[]'::jsonb),'units',coalesce((select j from uc),'[]'::jsonb),'sources',coalesce((select j from sc),'[]'::jsonb)) into v_result;
 return v_result;
end; $function$
;
CREATE OR REPLACE FUNCTION private.resolve_assessment_stage(p_exam_id uuid DEFAULT NULL::uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare ids uuid[];
begin
 select array_agg(s.id order by s.id) into ids from public.exam_stages s join public.exams e on e.id=s.exam_id
 join public.student_exam_preferences ep on ep.exam_id=e.id and ep.student_id=auth.uid()
 where e.is_active and e.engine_ready and e.id=coalesce(p_exam_id,(public.student_exam_workspace()->>'primary_exam_id')::uuid)
 and exists(select 1 from public.papers p where p.stage_id=s.id and p.is_active and public.student_context_allowed(e.id,p.id,null));
 if coalesce(cardinality(ids),0)<>1 then raise exception 'Select an explicit examination and stage';end if;
 return ids[1];
end $function$
;
revoke all on function public.student_workspace_quick_preview(uuid,uuid,integer) from public,anon,authenticated;
grant execute on function public.student_workspace_quick_preview(uuid,uuid,integer) to authenticated;;
