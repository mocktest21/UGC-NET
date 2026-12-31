alter table mentorship_private.bookings add column if not exists exam_id uuid references public.exams(id) on delete restrict;
create or replace function notification_private.primary_scope(m notification_private.messages,s uuid)
returns boolean language sql stable set search_path='' as $$
 select s=auth.uid() and (m.audience in ('all','individual') or exists(select 1 from public.exams e where e.id=student_workspace_private.primary_exam_id() and (m.audience='exam' and m.target_id=e.id or m.audience='paper' and exists(select 1 from public.papers p where p.id=m.target_id and p.exam_id=e.id) or m.audience='subject' and exists(select 1 from public.subjects x where x.id=m.target_id and x.exam_id=e.id))))
$$;
revoke all on function notification_private.primary_scope(notification_private.messages,uuid) from public,anon,authenticated;
create or replace function mentorship_private.primary_mentor_allowed(p_mentor uuid)
returns boolean language sql stable set search_path='' as $$
 select student_workspace_private.primary_exam_id() is not null and (not exists(select 1 from mentorship_private.mentor_subjects ms where ms.mentor_id=p_mentor) or exists(select 1 from mentorship_private.mentor_subjects ms join public.subjects s on s.id=ms.subject_id where ms.mentor_id=p_mentor and s.exam_id=student_workspace_private.primary_exam_id() and public.student_context_allowed(s.exam_id,s.paper_id,s.id)))
$$;
revoke all on function mentorship_private.primary_mentor_allowed(uuid) from public,anon,authenticated;
CREATE OR REPLACE FUNCTION notification_private.matches(m notification_private.messages, s uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 select case m.audience
 when 'all' then true
 when 'individual' then s=any(m.recipients)
 when 'exam' then exists(select 1 from public.student_exam_preferences p where p.student_id=s and p.exam_id=m.target_id)
 when 'paper' then exists(select 1 from public.student_exam_preferences p join public.papers x on x.exam_id=p.exam_id left join public.paper_rules pr on pr.paper_id=x.id where p.student_id=s and x.id=m.target_id and x.is_active and coalesce(pr.subject_mode,'all')<>'multiple' and (not (coalesce(pr.subject_mode,'all')='one' or exists(select 1 from public.exam_full_length_patterns f where f.audience_paper_id=x.id)) or exists(select 1 from public.subjects t where t.id=p.selected_subject_id and t.paper_id=x.id and t.is_active)))
 when 'subject' then exists(select 1 from public.student_exam_preferences p join public.subjects t on t.exam_id=p.exam_id join public.papers x on x.id=t.paper_id left join public.paper_rules pr on pr.paper_id=x.id where p.student_id=s and t.id=m.target_id and t.is_active and x.is_active and coalesce(pr.subject_mode,'all')<>'multiple' and (not (coalesce(pr.subject_mode,'all')='one' or exists(select 1 from public.exam_full_length_patterns f where f.audience_paper_id=x.id)) or p.selected_subject_id=t.id))
 else false end
$function$;
CREATE OR REPLACE FUNCTION public.student_notification_feed(p_channel text DEFAULT 'inapp'::text, p_unread boolean DEFAULT false, p_page integer DEFAULT 1)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare s uuid:=question_report_private.require_student(); result jsonb;
begin
 if p_channel is null or p_channel not in ('inapp','dashboard') then raise exception 'Invalid channel' using errcode='22023';end if;
 with base as (select m.id,m.publish_at,m.pinned,m.priority,r.read_at,notification_private.payload(m,r) payload from notification_private.messages m left join notification_private.receipts r on r.message_id=m.id and r.student_id=s where p_channel=any(m.channels) and notification_private.visible(m,s) and (p_channel='inapp' or notification_private.primary_scope(m,s))),
 page as (select * from base where not coalesce(p_unread,false) or read_at is null order by pinned desc,publish_at desc,id limit 50 offset (least(greatest(coalesce(p_page,1),1),1000000)::bigint-1)*50)
 select jsonb_build_object('unread',(select count(*) from base where read_at is null),'rows',coalesce((select jsonb_agg(payload order by pinned desc,publish_at desc,id) from page),'[]'::jsonb)) into result;
 return result;
end $function$;
CREATE OR REPLACE FUNCTION public.student_notification_next_popup()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare s uuid:=question_report_private.require_student(); m notification_private.messages%rowtype; r notification_private.receipts%rowtype;
begin
 perform pg_advisory_xact_lock(hashtextextended('notification-popup:'||s::text,0));
 if exists(select 1 from public.test_attempts a where a.student_id=s and a.status='in_progress' and a.timer_started_at is not null and (a.expires_at is null or a.expires_at>now())) then return null;end if;
 -- prevent stacked prompts across tabs/devices
 if exists(select 1 from notification_private.receipts z where z.student_id=s and z.popup_at>now()-interval '5 minutes') then return null;end if;
 select x.* into m from notification_private.messages x left join notification_private.receipts z on z.message_id=x.id and z.student_id=s
 where 'popup'=any(x.channels) and notification_private.visible(x,s) and notification_private.primary_scope(x,s) and z.acknowledged_at is null and (z.popup_at is null or (x.popup_frequency in ('daily','ack') and (z.popup_at at time zone 'Asia/Kolkata')::date<(now() at time zone 'Asia/Kolkata')::date))
 order by case x.priority when 'urgent' then 0 when 'important' then 1 else 2 end,x.pinned desc,x.publish_at desc,x.id limit 1;
 if not found then return null;end if;
 insert into notification_private.receipts(message_id,student_id,popup_at,viewed_at,popup_count) values(m.id,s,now(),now(),1) on conflict(message_id,student_id) do update set popup_at=now(),viewed_at=coalesce(notification_private.receipts.viewed_at,now()),popup_count=notification_private.receipts.popup_count+1 returning * into r;
 return notification_private.payload(m,r);
end $function$;
CREATE OR REPLACE FUNCTION public.student_mentor_catalog(p_search text DEFAULT NULL::text, p_subject_id uuid DEFAULT NULL::uuid, p_page integer DEFAULT 1)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
 perform question_report_private.require_student();
 return coalesce((select jsonb_agg(to_jsonb(x)) from (
 select m.id,m.name,m.headline,m.bio,m.qualifications,m.expertise,m.languages,m.education,m.experience_years,m.photo_path,m.verified,
 coalesce((select jsonb_agg(s.name order by s.name) from mentorship_private.mentor_subjects ms join public.subjects s on s.id=ms.subject_id where ms.mentor_id=m.id),'[]') subjects,
 (select round(avg(r.rating),1) from mentorship_private.reviews r join mentorship_private.bookings b on b.id=r.booking_id where b.mentor_id=m.id and r.state='published') rating,
 (select count(*) from mentorship_private.reviews r join mentorship_private.bookings b on b.id=r.booking_id where b.mentor_id=m.id and r.state='published') review_count,
 (select count(*) from mentorship_private.bookings b where b.mentor_id=m.id and b.status='completed') completed_sessions,
 coalesce((select jsonb_agg(jsonb_build_object('id',s.id,'title',s.title,'description',s.description,'durationMinutes',s.duration_minutes,'pricePaise',s.price_paise,'booking_enabled',s.price_paise=0,'is_general',s.is_general) order by s.is_general desc,s.title) from mentorship_private.services s where s.mentor_id=m.id and s.active),'[]') sessions
 from mentorship_private.mentors m where m.state='published' and mentorship_private.primary_mentor_allowed(m.id) and (p_search is null or m.name ilike '%'||left(p_search,100)||'%' or m.headline ilike '%'||left(p_search,100)||'%') and (p_subject_id is null or not exists(select 1 from mentorship_private.mentor_subjects ms where ms.mentor_id=m.id) or exists(select 1 from mentorship_private.mentor_subjects ms join public.subjects sb on sb.id=ms.subject_id where ms.mentor_id=m.id and ms.subject_id=p_subject_id and public.student_context_allowed(sb.exam_id,sb.paper_id,sb.id) and sb.exam_id=student_workspace_private.primary_exam_id())) order by m.name,m.id limit 50 offset (least(greatest(coalesce(p_page,1),1),1000000)::bigint-1)*50
 ) x),'[]');
end $function$;
CREATE OR REPLACE FUNCTION public.student_mentor_book(p_service_id uuid, p_start timestamp with time zone, p_request_id uuid, p_notes text DEFAULT NULL::text, p_consent boolean DEFAULT false)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare s uuid:=question_report_private.require_student();m mentorship_private.mentors%rowtype;v mentorship_private.services%rowtype;b mentorship_private.bookings%rowtype;bid uuid;eid uuid:=student_workspace_private.primary_exam_id();
begin
 if p_request_id is null or length(coalesce(p_notes,''))>1000 then raise exception 'Invalid booking request' using errcode='22023';end if;
 perform pg_advisory_xact_lock(hashtextextended('mentorship-student:'||s::text,0));
 select * into b from mentorship_private.bookings where student_id=s and request_id=p_request_id;
 if found then if b.service_id<>p_service_id or b.starts_at is distinct from p_start then raise exception 'Request already used' using errcode='22023';end if;return b.id;end if;
 select * into v from mentorship_private.services where id=p_service_id;
 if not found then raise exception 'Session unavailable' using errcode='22023';end if;
 perform pg_advisory_xact_lock(hashtextextended('mentor:'||v.mentor_id::text,0));
 select * into v from mentorship_private.services where id=p_service_id and active;
 select * into m from mentorship_private.mentors where id=v.mentor_id and state='published';
 if not found or m.account_id=s or v.price_paise is null then raise exception 'Session unavailable' using errcode='22023';end if;
 if eid is null or not mentorship_private.primary_mentor_allowed(m.id) then raise exception 'Mentor unavailable for your primary exam' using errcode='22023';end if;
 if v.price_paise<>0 then raise exception 'Paid checkout not yet enabled' using errcode='22023';end if;
 if not mentorship_private.slot_available(m.id,v.id,p_start,null) then raise exception 'Slot unavailable' using errcode='22023';end if;
 if exists(select 1 from mentorship_private.bookings existing where existing.student_id=s and (existing.status='confirmed' or (existing.status='held' and existing.hold_expires_at>now())) and existing.starts_at<p_start+make_interval(mins=>v.duration_minutes) and existing.ends_at>p_start) then raise exception 'Overlapping booking' using errcode='22023';end if;
 if (select count(*) from mentorship_private.bookings where student_id=s and status='confirmed' and ends_at>now())>=5 then raise exception 'Upcoming booking limit reached' using errcode='54000';end if;
 insert into mentorship_private.bookings(student_id,mentor_id,service_id,starts_at,ends_at,buffer_minutes,mentor_name,session_title,price_paise,notes,analytics_consent,consent_at,mentor_account_id,request_id,exam_id)
 values(s,m.id,v.id,p_start,p_start+make_interval(mins=>v.duration_minutes),m.buffer_minutes,m.name,v.title,v.price_paise,nullif(btrim(p_notes),''),coalesce(p_consent,false) and m.account_id is not null,case when p_consent and m.account_id is not null then now() end,m.account_id,p_request_id,eid) returning id into bid;
 perform mentorship_private.record_event(bid,'confirmed');
 return bid;
end $function$;
CREATE OR REPLACE FUNCTION public.student_mentor_consent(p_booking_id uuid, p_consent boolean)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare s uuid:=question_report_private.require_student();
begin
 update mentorship_private.bookings b set exam_id=case when p_consent then coalesce(b.exam_id,student_workspace_private.primary_exam_id()) else b.exam_id end,analytics_consent=coalesce(p_consent,false),consent_at=case when p_consent then now() end,updated_at=now() where b.id=p_booking_id and b.student_id=s and (not coalesce(p_consent,false) or (b.status='confirmed' and b.ends_at>now() and coalesce(b.exam_id,student_workspace_private.primary_exam_id()) is not null and exists(select 1 from mentorship_private.mentors m where m.id=b.mentor_id and m.account_id=b.mentor_account_id and m.account_id is not null)));
 if not found then return false;end if;
 perform mentorship_private.record_event(p_booking_id,'consent_changed',jsonb_build_object('consent',coalesce(p_consent,false)));return true;
end $function$;
CREATE OR REPLACE FUNCTION public.student_mentor_bookings(p_page integer DEFAULT 1)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare s uuid:=question_report_private.require_student();
begin
 return coalesce((select jsonb_agg(to_jsonb(x)) from (select b.id,b.mentor_id,b.mentor_name,b.service_id,b.session_title,b.starts_at,b.ends_at,b.status,b.price_paise,b.paid_paise,b.payment_status,b.refund_status,(b.analytics_consent and b.exam_id is not null) analytics_consent,b.exam_id,(select e.name from public.exams e where e.id=b.exam_id) exam_name,b.notes,b.cancelled_reason,m.photo_path,(b.status='confirmed' and b.meeting_url is not null and now() between b.starts_at-interval '10 minutes' and b.ends_at) join_available,exists(select 1 from mentorship_private.reviews r where r.booking_id=b.id) reviewed from mentorship_private.bookings b join mentorship_private.mentors m on m.id=b.mentor_id where b.student_id=s order by b.starts_at desc,b.id limit 50 offset (least(greatest(coalesce(p_page,1),1),1000000)::bigint-1)*50) x),'[]');
end $function$;
CREATE OR REPLACE FUNCTION public.mentor_session_analytics(p_booking_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare actor uuid:=auth.uid();b mentorship_private.bookings%rowtype; result jsonb;
begin
 if not student_admin_private.session_allowed() then raise exception 'Active session required' using errcode='42501';end if;
 select z.* into b from mentorship_private.bookings z join mentorship_private.mentors m on m.id=z.mentor_id where z.id=p_booking_id and z.mentor_account_id=actor and m.account_id=actor and z.exam_id is not null and z.analytics_consent and z.consent_at is not null and z.status='confirmed' and now() between z.starts_at-interval '24 hours' and z.ends_at;
 if not found then raise exception 'Analytics sharing unavailable' using errcode='42501';end if;
 with a as (select x.id,x.score,x.max_score,x.accuracy,x.time_taken_seconds,x.submitted_at from public.test_attempts x join public.tests t on t.id=x.test_id where x.student_id=b.student_id and t.exam_id=b.exam_id and x.status in ('submitted','auto_submitted') and x.submitted_at>=now()-interval '90 days' and (t.mode='practice' or (t.status='published' and x.result_published_at<=now() and (t.result_visibility in ('immediate','after_submission','manual') or (t.result_visibility='after_window' and t.ends_at<=now())))) order by x.submitted_at desc limit 200),
 units as (select q.unit_id,u.name unit_name,count(*) filter(where sr.response is not null) attempted,count(*) filter(where sr.is_correct is true) correct,round(avg(sr.time_spent_seconds) filter(where sr.response is not null),1) avg_seconds from a join public.student_responses sr on sr.attempt_id=a.id join public.test_questions tq on tq.id=sr.test_question_id join public.questions q on q.id=tq.question_id join public.units u on u.id=q.unit_id group by q.unit_id,u.name order by count(*) desc limit 50)
 select jsonb_build_object('exam_id',b.exam_id,'period_days',90,'attempts',count(*),'average_accuracy',round(avg(accuracy),1),'average_time_seconds',round(avg(time_taken_seconds),1),'practice_days',count(distinct (submitted_at at time zone 'Asia/Kolkata')::date),'units',coalesce((select jsonb_agg(to_jsonb(units)) from units),'[]')) into result from a;
 perform mentorship_private.record_event(b.id,'analytics_accessed');
 return result;
end $function$;
CREATE OR REPLACE FUNCTION public.student_support_ticket_create(p_request_id uuid, p_category text, p_subject text, p_description text, p_exam_id uuid DEFAULT NULL::uuid, p_attachment_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare s uuid:=question_report_private.require_student();t support_private.tickets%rowtype;sub text:=btrim(p_subject);descr text:=btrim(p_description);
begin
 if p_request_id is null or p_category is null or p_category not in ('technical','account','test','mentorship','payment','other') or length(coalesce(sub,'')) not between 1 and 150 or length(coalesce(descr,'')) not between 1 and 3000 then raise exception 'Invalid ticket' using errcode='22023';end if;
 perform pg_advisory_xact_lock(hashtextextended('support:'||s::text,0));
 select * into t from support_private.tickets where student_id=s and request_id=p_request_id;
 if found then
 p_exam_id:=coalesce(p_exam_id,t.exam_id);
 if t.category<>p_category or t.subject<>sub or t.description<>descr or t.exam_id is distinct from p_exam_id or t.attachment_id is distinct from p_attachment_id then raise exception 'Request ID already used' using errcode='22023';end if;
 return jsonb_build_object('id',t.id,'ticket_number','MB-'||lpad(t.ticket_number::text,greatest(6,length(t.ticket_number::text)),'0'),'duplicate',true);
 end if;
 p_exam_id:=coalesce(p_exam_id,student_workspace_private.primary_exam_id());
 select * into t from support_private.tickets x where x.student_id=s and x.category=p_category and x.subject=sub and x.description=descr and x.exam_id is not distinct from p_exam_id and x.status<>'resolved' and x.created_at>now()-interval '24 hours' order by x.created_at desc limit 1;
 if found then return jsonb_build_object('id',t.id,'ticket_number','MB-'||lpad(t.ticket_number::text,greatest(6,length(t.ticket_number::text)),'0'),'duplicate',true);end if;
 if (select count(*) from support_private.tickets x where x.student_id=s and x.created_at>now()-interval '24 hours')>=5 then raise exception 'Daily ticket limit reached' using errcode='54000';end if;
 perform support_private.check_exam(s,p_exam_id);
 perform support_private.attach(p_attachment_id,s,'ticket');
 insert into support_private.tickets(student_id,request_id,category,subject,description,exam_id,attachment_id) values(s,p_request_id,p_category,sub,descr,p_exam_id,p_attachment_id) returning * into t;
 return jsonb_build_object('id',t.id,'ticket_number','MB-'||lpad(t.ticket_number::text,greatest(6,length(t.ticket_number::text)),'0'),'duplicate',false);
end $function$;
CREATE OR REPLACE FUNCTION public.student_feedback_submit(p_request_id uuid, p_category text, p_rating integer, p_body text DEFAULT NULL::text, p_exam_id uuid DEFAULT NULL::uuid, p_attachment_id uuid DEFAULT NULL::uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare s uuid:=question_report_private.require_student();f support_private.feedback%rowtype;msg text:=nullif(btrim(p_body),'');
begin
 if p_request_id is null or p_category is null or p_category not in ('general','suggestion','content','usability','other') or p_rating is null or p_rating not between 1 and 5 or length(coalesce(msg,''))>2000 then raise exception 'Invalid feedback' using errcode='22023';end if;
 perform pg_advisory_xact_lock(hashtextextended('support:'||s::text,0));
 select * into f from support_private.feedback where student_id=s and request_id=p_request_id;
 if found then p_exam_id:=coalesce(p_exam_id,f.exam_id);if f.category<>p_category or f.rating<>p_rating or f.body is distinct from msg or f.exam_id is distinct from p_exam_id or f.attachment_id is distinct from p_attachment_id then raise exception 'Request ID already used' using errcode='22023';end if;return f.id;end if;
 p_exam_id:=coalesce(p_exam_id,student_workspace_private.primary_exam_id());
 select * into f from support_private.feedback x where x.student_id=s and x.category=p_category and x.rating=p_rating and x.body is not distinct from msg and x.exam_id is not distinct from p_exam_id and x.created_at>now()-interval '24 hours' order by x.created_at desc limit 1;
 if found then return f.id;end if;
 if (select count(*) from support_private.feedback x where x.student_id=s and x.created_at>now()-interval '24 hours')>=3 then raise exception 'Daily feedback limit reached' using errcode='54000';end if;
 perform support_private.check_exam(s,p_exam_id);perform support_private.attach(p_attachment_id,s,'feedback');
 insert into support_private.feedback(student_id,request_id,category,rating,body,exam_id,attachment_id) values(s,p_request_id,p_category,p_rating,msg,p_exam_id,p_attachment_id) returning * into f;
 return f.id;
end $function$;
CREATE OR REPLACE FUNCTION public.student_record_feature_day(p_feature text, p_exam_id uuid, p_paper_id uuid DEFAULT NULL::uuid, p_subject_id uuid DEFAULT NULL::uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare actor uuid:=question_report_private.require_student();d date:=(now() at time zone 'Asia/Kolkata')::date;k text;paper uuid:=p_paper_id;
begin
 if p_feature is null or p_feature not in ('smart_quiz','build_test','mock_test','pyq','live_test','mentorship') or p_exam_id is null then raise exception 'Invalid feature' using errcode='22023';end if;
 perform business_analytics_private.validate_scope(p_exam_id,p_paper_id,p_subject_id);
 if paper is null and p_subject_id is not null then select paper_id into paper from public.subjects where id=p_subject_id;end if;
 if p_exam_id is distinct from student_workspace_private.primary_exam_id() or not public.student_context_allowed(p_exam_id,paper,p_subject_id) then raise exception 'Scope not enrolled' using errcode='42501';end if;
 k:=coalesce(paper::text,'-')||':'||coalesce(p_subject_id::text,'-');
 perform pg_advisory_xact_lock(hashtextextended('analytics-feature:'||actor::text,0));
 if (select count(*) from business_analytics_private.feature_days f where f.student_id=actor and f.activity_date=d)>=60 then return false;end if;
 insert into business_analytics_private.feature_days(student_id,activity_date,feature,exam_id,scope_key,paper_id,subject_id) values(actor,d,p_feature,p_exam_id,k,paper,p_subject_id) on conflict do nothing;
 return found;
end $function$;;
