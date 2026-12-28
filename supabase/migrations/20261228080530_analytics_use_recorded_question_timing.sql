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
 where a.student_id=uid and a.status in ('submitted','auto_submitted') and a.score is not null and exists(select 1 from subjects s where s.exam_id=t.exam_id)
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
end $function$;
revoke all on function public.student_get_preparation_analytics(date,date) from public,anon,authenticated;
grant execute on function public.student_get_preparation_analytics(date,date) to authenticated;
