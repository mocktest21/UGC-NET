-- Automatic event capture and bounded delivery. Baseline existing content to avoid notifying all historic imports.
insert into notification_private.seen_events(event_key) select 'question:'||id::text from public.questions where status='approved' on conflict do nothing;
insert into notification_private.seen_events(event_key) select 'test:'||id::text from public.tests where status='published' on conflict do nothing;
insert into notification_private.seen_events(event_key) select 'schedule:'||id::text from public.exam_schedule_history on conflict do nothing;
insert into notification_private.seen_events(event_key) select 'result:'||id::text from public.test_attempts where status in ('submitted','auto_submitted') and (result_published_at is not null or exists(select 1 from public.tests t where t.id=test_id and t.mode='practice')) on conflict do nothing;

create function notification_private.tick() returns void language plpgsql security definer set search_path='' as $$
declare x record; k text; n integer; local_day text:=(now() at time zone 'Asia/Kolkata')::date::text;
begin
 if not pg_try_advisory_xact_lock(hashtextextended('notification-tick',0)) then return;end if;
 -- Consolidate first-time approvals in each exam/paper/subject into one notification per scan.
 for x in (
 with candidates as (select q.id,q.exam_id,q.paper_id,q.subject_id,q.import_batch_id from public.questions q where q.status='approved' and not exists(select 1 from notification_private.seen_events e where e.event_key='question:'||q.id::text) order by q.id limit 5000)
 select exam_id,paper_id,subject_id,import_batch_id,array_agg(id) ids,count(*) amount from candidates group by exam_id,paper_id,subject_id,import_batch_id
 ) loop
 insert into notification_private.seen_events(event_key) select 'question:'||id::text from unnest(x.ids) id on conflict do nothing;
 insert into notification_private.messages(title,body,category,channels,audience,target_id,state,publish_at,expires_at,action_label,action_path,event_key)
 values(x.amount||' new questions added','New practice questions are available for your exam.','content',array['inapp','dashboard'],case when exists(select 1 from public.papers where id=x.paper_id and is_compulsory) then 'paper' else 'subject' end,case when exists(select 1 from public.papers where id=x.paper_id and is_compulsory) then x.paper_id else x.subject_id end,'published',now(),now()+interval '30 days','Start practising','/dashboard','question-batch:'||x.ids[1]::text) on conflict(event_key) do nothing;
 end loop;
 -- Published tests: use stable test IDs to avoid duplicate publication notifications.
 for x in (select t.* from public.tests t where t.status='published' and t.creation_type='admin' and t.exam_id is not null and not exists(select 1 from notification_private.seen_events e where e.event_key='test:'||t.id::text) order by t.id limit 200) loop
 insert into notification_private.seen_events(event_key) values('test:'||x.id::text) on conflict do nothing;
 insert into notification_private.messages(title,body,category,channels,audience,target_id,state,publish_at,expires_at,action_label,action_path,event_key)
 values(case when x.mode='live' then 'New live test scheduled' when x.test_category='pyq' then 'New previous-year paper added' else 'New mock test available' end,left(x.title,2000),case when x.mode='live' then 'live' else 'content' end,array['inapp','dashboard'],case when x.subject_id is not null and not exists(select 1 from public.papers where id=x.paper_id and is_compulsory) then 'subject' when x.paper_id is not null then 'paper' else 'exam' end,case when x.subject_id is not null and not exists(select 1 from public.papers where id=x.paper_id and is_compulsory) then x.subject_id else coalesce(x.paper_id,x.exam_id) end,'published',now(),now()+interval '30 days','Open Mock Buddy','/dashboard','test:'||x.id::text) on conflict(event_key) do nothing;
 end loop;
 -- Reminder expires at the actual start; no stale push after the event.
 for x in (select t.* from public.tests t where t.mode='live' and t.status='published' and t.exam_id is not null and t.starts_at>now() and t.starts_at<=now()+interval '15 minutes' limit 200) loop
 insert into notification_private.messages(title,body,category,channels,priority,audience,target_id,state,publish_at,expires_at,action_label,action_path,event_key)
 values('Your live test is starting soon',left(x.title,2000),'live',array['inapp','push'],'important',case when x.subject_id is not null and not exists(select 1 from public.papers where id=x.paper_id and is_compulsory) then 'subject' when x.paper_id is not null then 'paper' else 'exam' end,case when x.subject_id is not null and not exists(select 1 from public.papers where id=x.paper_id and is_compulsory) then x.subject_id else coalesce(x.paper_id,x.exam_id) end,'published',now(),x.starts_at,'Open Mock Buddy','/dashboard','live-reminder:'||x.id::text||':'||extract(epoch from x.starts_at)::text) on conflict(event_key) do nothing;
 end loop;
 for x in (select h.id,c.exam_id,s.subject_id from public.exam_schedule_history h join public.exam_cycles c on c.id=h.cycle_id left join public.exam_cycle_schedules s on s.id=h.schedule_id where not exists(select 1 from notification_private.seen_events e where e.event_key='schedule:'||h.id::text) order by h.id limit 200) loop
 insert into notification_private.seen_events(event_key) values('schedule:'||x.id::text) on conflict do nothing;
 insert into notification_private.messages(title,body,category,channels,audience,target_id,state,publish_at,expires_at,event_key,action_label,action_path)
 values('Exam schedule updated','Check the latest exam schedule in Mock Buddy.','exam',array['inapp','dashboard','push'],case when x.subject_id is null then 'exam' else 'subject' end,coalesce(x.subject_id,x.exam_id),'published',now(),now()+interval '30 days','schedule:'||x.id::text,'View updates','/dashboard') on conflict(event_key) do nothing;
 end loop;
 -- Personal resolution notices remain invisible until the corresponding result is released.
 for x in (select n.id,n.recipient_id,n.message,r.attempt_id from question_report_private.notices n join question_report_private.reports r on r.id=n.report_id where not exists(select 1 from notification_private.messages m where m.event_key='report:'||n.id::text) order by n.created_at limit 500) loop
 insert into notification_private.messages(title,body,category,channels,audience,recipients,state,publish_at,event_key,source_attempt_id)
 values('Question report reviewed',left(x.message,2000),'report',array['inapp','push'],'individual',array[x.recipient_id],'published',now(),'report:'||x.id::text,x.attempt_id) on conflict(event_key) do nothing;
 end loop;
 -- Result release only, not provisional score. No automatic practice result spam.
 for x in (select a.id,a.student_id,t.title from public.test_attempts a join public.tests t on t.id=a.test_id where t.mode<>'practice' and a.status in ('submitted','auto_submitted') and t.status='published' and a.result_published_at<=now() and (t.result_visibility in ('immediate','after_submission','manual') or (t.result_visibility='after_window' and t.ends_at<=now())) and not exists(select 1 from notification_private.seen_events e where e.event_key='result:'||a.id::text) order by a.id limit 500) loop
 insert into notification_private.seen_events(event_key) values('result:'||x.id::text) on conflict do nothing;
 insert into notification_private.messages(title,body,category,channels,audience,recipients,state,publish_at,event_key,source_attempt_id,action_label,action_path)
 values('Your test result is available',left(x.title,2000),'result',array['inapp','push'],'individual',array[x.student_id],'published',now(),'result:'||x.id::text,x.id,'View results','/dashboard') on conflict(event_key) do nothing;
 end loop;
 -- Optional daily reminder only for opted-in students with a configured goal.
 if extract(hour from now() at time zone 'Asia/Kolkata') between 18 and 20 then
 for x in (select p.student_id from notification_private.preferences p join public.student_daily_targets d on d.student_id=p.student_id where p.practice_enabled and (d.daily_mock_target>0 or d.daily_question_target>0) and not exists(select 1 from notification_private.messages m where m.event_key='practice:'||p.student_id::text||':'||local_day) and not exists(select 1 from public.test_attempts a where a.student_id=p.student_id and a.submitted_at>=(date_trunc('day',now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata')) order by p.student_id limit 500) loop
 insert into notification_private.messages(title,body,category,channels,audience,recipients,state,publish_at,expires_at,event_key)
 values('Time for a little practice','Keep working towards your daily practice goal.','practice',array['inapp','push'],'individual',array[x.student_id],'published',now(),(date_trunc('day',now() at time zone 'Asia/Kolkata')+interval '1 day') at time zone 'Asia/Kolkata','practice:'||x.student_id::text||':'||local_day) on conflict(event_key) do nothing;
 end loop;
 end if;
 -- Queue only recent notifications and opted-in devices; never backfill old pushes.
 insert into notification_private.push_queue(message_id,device_id)
 select m.id,d.id from notification_private.messages m join notification_private.devices d on d.active and d.updated_at<=now() join notification_private.preferences p on p.student_id=d.student_id and p.push_enabled
 where 'push'=any(m.channels) and m.publish_at>now()-interval '24 hours' and m.publish_at<=now() and notification_private.visible(m,d.student_id) and not exists(select 1 from notification_private.push_queue q where q.message_id=m.id and q.device_id=d.id)
 order by m.publish_at,d.id limit 1000 on conflict(message_id,device_id) do nothing;
end $$;
revoke all on function notification_private.tick() from public,anon,authenticated;
-- Service worker API: trusted server only. Re-check preference/visibility before leasing.
create function public.notification_push_claim(p_limit integer default 20) returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb;
begin
 update notification_private.push_queue q set status='cancelled',lease_until=null from notification_private.devices d,notification_private.messages m where q.device_id=d.id and q.message_id=m.id and q.status in ('pending','sending') and (not d.active or not notification_private.visible(m,d.student_id) or not exists(select 1 from notification_private.preferences p where p.student_id=d.student_id and p.push_enabled) or q.created_at<now()-interval '24 hours' or q.attempts>=5);
 with eligible as (select q.id from notification_private.push_queue q where (q.status='pending' and q.next_at<=now() or q.status='sending' and q.lease_until<=now()) and q.attempts<5 order by q.next_at,q.id limit least(greatest(coalesce(p_limit,20),1),50) for update skip locked),
 leased as (update notification_private.push_queue q set status='sending',attempts=attempts+1,lease_until=now()+interval '5 minutes' from eligible e where q.id=e.id returning q.*)
 select coalesce(jsonb_agg(jsonb_build_object('id',q.id,'attempt',q.attempts,'endpoint',d.endpoint,'p256dh',d.p256dh,'auth',d.auth_key,'message_id',m.id,'ttl',least(3600,greatest(0,extract(epoch from coalesce(m.expires_at,now()+interval '1 hour')-now())::integer)))),'[]'::jsonb) into result from leased q join notification_private.devices d on d.id=q.device_id join notification_private.messages m on m.id=q.message_id;
 return result;
end $$;
create function public.notification_push_finish(p_id bigint,p_attempt integer,p_status text) returns boolean language plpgsql security definer set search_path='' as $$
declare d uuid;
begin
 if p_status is null or p_status not in ('sent','retry','failed','gone') then raise exception 'Invalid delivery result' using errcode='22023';end if;
 update notification_private.push_queue set status=case when p_status='sent' then 'sent' when p_status='retry' and attempts<5 then 'pending' else 'failed' end,next_at=now()+make_interval(mins=>least(60,2^attempts::integer)::integer),lease_until=null,last_error=case when p_status='sent' then null else p_status end where id=p_id and status='sending' and attempts=p_attempt returning device_id into d;
 if d is null then return false;end if;
 if p_status='gone' then update notification_private.devices set active=false,updated_at=now() where id=d;end if;
 return true;
end $$;
revoke all on function public.notification_push_claim(integer),public.notification_push_finish(bigint,integer,text) from public,anon,authenticated;
grant execute on function public.notification_push_claim(integer),public.notification_push_finish(bigint,integer,text) to service_role;

