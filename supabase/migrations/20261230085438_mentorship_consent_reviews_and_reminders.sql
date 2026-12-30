create function public.mentor_assigned_sessions(p_page integer default 1) returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid();
begin
 if not student_admin_private.session_allowed() or not exists(select 1 from mentorship_private.mentors m where m.account_id=actor) then raise exception 'Mentor access required' using errcode='42501';end if;
 return coalesce((select jsonb_agg(to_jsonb(x)) from (
 select b.id,b.mentor_id,b.session_title,b.starts_at,b.ends_at,b.status,b.notes,b.analytics_consent,
 case when b.status='confirmed' and now() between b.starts_at-interval '10 minutes' and b.ends_at then b.meeting_url end meeting_url
 from mentorship_private.bookings b join mentorship_private.mentors m on m.id=b.mentor_id where m.account_id=actor and b.mentor_account_id=actor and b.status in ('confirmed','completed','no_show','cancelled') order by b.starts_at desc,b.id limit 50 offset (least(greatest(coalesce(p_page,1),1),1000000)::bigint-1)*50
 ) x),'[]');
end $$;
-- Only a linked mentor, with explicit revocable consent, during the session window.
-- Return bounded academic aggregates, not responses, question text, keys or student contact data.
create function public.mentor_session_analytics(p_booking_id uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid();b mentorship_private.bookings%rowtype; result jsonb;
begin
 if not student_admin_private.session_allowed() then raise exception 'Active session required' using errcode='42501';end if;
 select z.* into b from mentorship_private.bookings z join mentorship_private.mentors m on m.id=z.mentor_id where z.id=p_booking_id and z.mentor_account_id=actor and m.account_id=actor and z.analytics_consent and z.consent_at is not null and z.status='confirmed' and now() between z.starts_at-interval '24 hours' and z.ends_at;
 if not found then raise exception 'Analytics sharing unavailable' using errcode='42501';end if;
 with a as (select x.id,x.score,x.max_score,x.accuracy,x.time_taken_seconds,x.submitted_at from public.test_attempts x join public.tests t on t.id=x.test_id where x.student_id=b.student_id and x.status in ('submitted','auto_submitted') and x.submitted_at>=now()-interval '90 days' and (t.mode='practice' or (t.status='published' and x.result_published_at<=now() and (t.result_visibility in ('immediate','after_submission','manual') or (t.result_visibility='after_window' and t.ends_at<=now())))) order by x.submitted_at desc limit 200),
 units as (select q.unit_id,u.name unit_name,count(*) filter(where sr.response is not null) attempted,count(*) filter(where sr.is_correct is true) correct,round(avg(sr.time_spent_seconds) filter(where sr.response is not null),1) avg_seconds from a join public.student_responses sr on sr.attempt_id=a.id join public.test_questions tq on tq.id=sr.test_question_id join public.questions q on q.id=tq.question_id join public.units u on u.id=q.unit_id group by q.unit_id,u.name order by count(*) desc limit 50)
 select jsonb_build_object('period_days',90,'attempts',count(*),'average_accuracy',round(avg(accuracy),1),'average_time_seconds',round(avg(time_taken_seconds),1),'practice_days',count(distinct (submitted_at at time zone 'Asia/Kolkata')::date),'units',coalesce((select jsonb_agg(to_jsonb(units)) from units),'[]')) into result from a;
 perform mentorship_private.record_event(b.id,'analytics_accessed');
 return result;
end $$;
create function public.student_mentor_reviews(p_mentor_id uuid,p_page integer default 1) returns jsonb language plpgsql security definer set search_path='' as $$
begin
 perform question_report_private.require_student();
 return coalesce((select jsonb_agg(to_jsonb(x)) from (select r.booking_id id,r.rating,r.body text,r.created_at from mentorship_private.reviews r join mentorship_private.bookings b on b.id=r.booking_id join mentorship_private.mentors m on m.id=b.mentor_id where m.id=p_mentor_id and m.state='published' and r.state='published' and b.status='completed' order by r.created_at desc,r.booking_id limit 50 offset (least(greatest(coalesce(p_page,1),1),1000000)::bigint-1)*50) x),'[]');
end $$;
create function public.admin_mentorship_summary() returns jsonb language plpgsql security definer set search_path='' as $$
begin
 perform question_report_private.require_admin();
 return jsonb_build_object('active_mentors',(select count(*) from mentorship_private.mentors where state='published'),'upcoming_sessions',(select count(*) from mentorship_private.bookings where status='confirmed' and ends_at>now()),'completed_sessions',(select count(*) from mentorship_private.bookings where status='completed'),'paid_paise',(select coalesce(sum(paid_paise),0) from mentorship_private.bookings),'refunded_paise',(select coalesce(sum(amount_paise),0) from mentorship_private.payment_events where kind='refund'),'pending_reviews',(select count(*) from mentorship_private.reviews where state='pending'),'payments_enabled',false);
end $$;
create function mentorship_private.tick() returns void language plpgsql security definer set search_path='' as $$
begin
 if not pg_try_advisory_xact_lock(hashtextextended('mentorship-tick',0)) then return;end if;
 update mentorship_private.bookings set status='expired',updated_at=now() where status='held' and hold_expires_at<=now();
 insert into notification_private.messages(title,body,category,channels,audience,recipients,state,publish_at,expires_at,action_label,action_path,event_key)
 select 'Mentorship session starts soon','Open My Sessions to check your upcoming session.','mentorship',array['inapp','push'],'individual',array[b.student_id],'published',now(),b.ends_at,'My Sessions','/mentorship?tab=sessions','mentorship-reminder:'||b.id::text||':'||extract(epoch from b.starts_at)::text
 from mentorship_private.bookings b where b.status='confirmed' and b.starts_at>now() and b.starts_at<=now()+interval '30 minutes' and not exists(select 1 from notification_private.messages n where n.event_key='mentorship-reminder:'||b.id::text||':'||extract(epoch from b.starts_at)::text) order by b.starts_at limit 500 on conflict(event_key) do nothing;
end $$;
revoke all on function mentorship_private.tick() from public,anon,authenticated;
revoke all on function public.mentor_assigned_sessions(integer),public.mentor_session_analytics(uuid),public.student_mentor_reviews(uuid,integer),public.admin_mentorship_summary() from public,anon,authenticated;
grant execute on function public.mentor_assigned_sessions(integer),public.mentor_session_analytics(uuid),public.student_mentor_reviews(uuid,integer),public.admin_mentorship_summary() to authenticated;
select cron.schedule('mockbuddy-mentorship-reminders','*/5 * * * *','select mentorship_private.tick();');

