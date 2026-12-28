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
 select a.id,a.test_id,a.score,a.max_score,a.attempt_number,coalesce(a.submitted_at,a.started_at) at_time,(coalesce(a.submitted_at,a.started_at) at time zone 'Asia/Kolkata')::date activity_date,t.title,t.duration_seconds,t.source_reattempt_test_id,t.source_live_test_id
 from public.test_attempts a join public.tests t on t.id=a.test_id
 where a.student_id=uid and a.status in ('submitted','auto_submitted') and a.score is not null and exists(select 1 from subjects s where s.exam_id=t.exam_id)
 and (t.mode<>'live' or (a.result_published_at<=now() and (t.result_visibility in ('immediate','after_submission') or (t.result_visibility='after_window' and t.ends_at<=now()))))
 ), responses as materialized (
 select a.id attempt_id,a.activity_date,q.id question_id,q.unit_id,q.topic_id,q.difficulty::text difficulty,s.paper_code,sr.is_correct,sr.awarded_marks,sr.time_spent_seconds seconds
 from attempts a join public.student_responses sr on sr.attempt_id=a.id join public.test_questions tq on tq.id=sr.test_question_id and tq.test_id=a.test_id join public.questions q on q.id=tq.question_id join subjects s on s.id=q.subject_id and s.paper_id=q.paper_id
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
 where q.exam_id=eid and q.paper_id=pid and q.subject_id=sid and q.status='approved' and (p_unit_id is null or q.unit_id=p_unit_id) and (p_difficulty is null or q.difficulty::text=p_difficulty)
 and not exists(select 1 from public.test_questions lq join public.tests lt on lt.id=lq.test_id where lq.question_id=q.id and lt.mode='live' and lt.status='published' and lt.ends_at>now())
 ), picked as (select question_id,version_id,marks,negative_marks from pool where not coalesce(p_unattempted,false) or not seen order by seen,random() limit 50)
 select coalesce(jsonb_agg(to_jsonb(picked)),'[]'::jsonb) into chosen from picked;
 n:=jsonb_array_length(chosen);if n=0 then raise exception 'No eligible questions available for this selection';end if;
 dur:=n*60;
 insert into public.tests(exam_id,paper_id,subject_id,title,description,mode,creation_type,status,duration_seconds,total_marks,created_by,published_at,shuffle_questions,shuffle_options,show_solutions)
 values(eid,pid,sid,case when p_unit_id is not null then 'Unit Drill' else initcap(p_difficulty)||' Difficulty Practice' end,'Focused practice generated from Analytics.','practice','generated','published',dur,(select sum(x.marks) from jsonb_to_recordset(chosen) x(marks numeric)),uid,now(),true,true,true) returning id into tid;
 insert into public.test_questions(test_id,question_id,question_version_id,section_title,position,marks,negative_marks,is_compulsory)
 select tid,x.question_id,x.version_id,'Focused Practice',row_number() over(order by random())::integer,x.marks,x.negative_marks,true from jsonb_to_recordset(chosen) x(question_id uuid,version_id uuid,marks numeric,negative_marks numeric);
 insert into public.test_question_answer_keys(test_question_id,answer_key,evaluation_rules) select tq.id,ak.answer_key,ak.evaluation_rules from public.test_questions tq join public.question_version_answer_keys ak on ak.question_version_id=tq.question_version_id where tq.test_id=tid;
 insert into public.test_attempts(test_id,student_id,attempt_number,status,expires_at,max_score) values(tid,uid,1,'in_progress',now()+make_interval(secs=>dur),(select total_marks from public.tests where id=tid)) returning id into aid;
 insert into public.student_responses(attempt_id,test_question_id) select aid,id from public.test_questions where test_id=tid;
 return jsonb_build_object('test_id',tid,'attempt_id',aid,'question_count',n,'duration_seconds',dur);
end $function$;

revoke all on function public.student_get_preparation_analytics(date,date) from public,anon,authenticated;
grant execute on function public.student_get_preparation_analytics(date,date) to authenticated;
revoke all on function public.student_start_preparation_drill(text,uuid,text,boolean) from public,anon,authenticated;
grant execute on function public.student_start_preparation_drill(text,uuid,text,boolean) to authenticated;
