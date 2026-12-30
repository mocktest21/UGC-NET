alter table mentorship_private.bookings add column mentor_account_id uuid;
create function mentorship_private.slot_available(p_mentor uuid,p_service uuid,p_start timestamptz,p_ignore uuid default null) returns boolean language plpgsql stable security definer set search_path='' as $$
declare m mentorship_private.mentors%rowtype; v mentorship_private.services%rowtype; dt timestamp; finish timestamp; finish_at timestamptz; day date; dow integer;
begin
 select * into m from mentorship_private.mentors where id=p_mentor and state='published';if not found then return false;end if;
 select * into v from mentorship_private.services where id=p_service and mentor_id=p_mentor and active;if not found then return false;end if;
 if p_start is null or p_start<now()+interval '15 minutes' or p_start>now()+interval '90 days' then return false;end if;
 dt:=p_start at time zone 'Asia/Kolkata';day:=dt::date;dow:=extract(isodow from dt)::int;
 if extract(minute from dt)::int%15<>0 or extract(second from dt)<>0 then return false;end if;
 finish_at:=p_start+make_interval(mins=>v.duration_minutes+m.buffer_minutes);finish:=finish_at at time zone 'Asia/Kolkata';
 if finish::date<>day then return false;end if;
 if not exists(select 1 from mentorship_private.availability a where a.mentor_id=m.id and a.active and not a.blocked and (a.on_date=day or (a.weekday=dow and not exists(select 1 from mentorship_private.availability e where e.mentor_id=m.id and e.active and e.on_date=day and not e.blocked))) and dt::time>=a.start_local and finish::time<=a.end_local) then return false;end if;
 if exists(select 1 from mentorship_private.availability a where a.mentor_id=m.id and a.active and a.blocked and (a.on_date=day or a.weekday=dow) and dt::time<a.end_local and finish::time>a.start_local) then return false;end if;
 if exists(select 1 from mentorship_private.bookings b where b.mentor_id=m.id and (p_ignore is null or b.id<>p_ignore) and (b.status='confirmed' or (b.status='held' and b.hold_expires_at>now())) and b.starts_at<finish_at and b.ends_at+make_interval(mins=>b.buffer_minutes)>p_start) then return false;end if;
 return true;
end $$;
create function mentorship_private.record_event(p_booking uuid,p_event text,p_details jsonb default '{}') returns void language plpgsql security definer set search_path='' as $$
declare b mentorship_private.bookings%rowtype; eid bigint; subject text; msg text;
begin
 select * into b from mentorship_private.bookings where id=p_booking;
 insert into mentorship_private.booking_history(booking_id,actor,event,details) values(p_booking,auth.uid(),p_event,p_details) returning id into eid;
 if p_event in ('confirmed','rescheduled','cancelled','completed','no_show','meeting_ready') then
 subject:=case p_event when 'confirmed' then 'Mentorship booking confirmed' when 'rescheduled' then 'Mentorship session rescheduled' when 'cancelled' then 'Mentorship session cancelled' when 'completed' then 'How was your mentorship session?' when 'meeting_ready' then 'Mentorship meeting link is ready' else 'Mentorship session status updated' end;
 msg:=case p_event when 'completed' then 'You can now review your completed session.' else 'Open My Sessions to check your booking details.' end;
 insert into notification_private.messages(title,body,category,channels,audience,recipients,state,publish_at,action_label,action_path,event_key)
 values(subject,msg,'mentorship',array['inapp','push'],'individual',array[b.student_id],'published',now(),'My Sessions','/mentorship?tab=sessions','mentorship-event:'||eid::text) on conflict(event_key) do nothing;
 end if;
end $$;
revoke all on function mentorship_private.slot_available(uuid,uuid,timestamptz,uuid),mentorship_private.record_event(uuid,text,jsonb) from public,anon,authenticated;
create function public.student_mentor_slots(p_service_id uuid,p_start_date date,p_days integer default 7) returns jsonb language plpgsql security definer set search_path='' as $$
declare s uuid:=question_report_private.require_student(); v mentorship_private.services%rowtype; start_day date; end_day date;
begin
 select * into v from mentorship_private.services where id=p_service_id and active;
 if not found or not exists(select 1 from mentorship_private.mentors where id=v.mentor_id and state='published') then return '[]';end if;
 start_day:=greatest(coalesce(p_start_date,(now() at time zone 'Asia/Kolkata')::date),(now() at time zone 'Asia/Kolkata')::date);
 end_day:=least(start_day+least(greatest(coalesce(p_days,7),1),14)-1,(now() at time zone 'Asia/Kolkata')::date+90);
 return coalesce((select jsonb_agg(jsonb_build_object('starts_at',x,'ends_at',x+make_interval(mins=>v.duration_minutes),'booking_enabled',v.price_paise=0) order by x) from generate_series(start_day::timestamp at time zone 'Asia/Kolkata',(end_day+1)::timestamp at time zone 'Asia/Kolkata'-interval '15 minutes',interval '15 minutes') x where mentorship_private.slot_available(v.mentor_id,v.id,x,null) and not exists(select 1 from mentorship_private.bookings b where b.student_id=s and (b.status='confirmed' or (b.status='held' and b.hold_expires_at>now())) and b.starts_at<x+make_interval(mins=>v.duration_minutes) and b.ends_at>x)),'[]');
end $$;
create function public.student_mentor_book(p_service_id uuid,p_start timestamptz,p_request_id uuid,p_notes text default null,p_consent boolean default false) returns uuid language plpgsql security definer set search_path='' as $$
declare s uuid:=question_report_private.require_student();m mentorship_private.mentors%rowtype;v mentorship_private.services%rowtype;b mentorship_private.bookings%rowtype;bid uuid;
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
 if v.price_paise<>0 then raise exception 'Paid checkout not yet enabled' using errcode='22023';end if;
 if not mentorship_private.slot_available(m.id,v.id,p_start,null) then raise exception 'Slot unavailable' using errcode='22023';end if;
 if exists(select 1 from mentorship_private.bookings b where b.student_id=s and (b.status='confirmed' or (b.status='held' and b.hold_expires_at>now())) and b.starts_at<p_start+make_interval(mins=>v.duration_minutes) and b.ends_at>p_start) then raise exception 'Overlapping booking' using errcode='22023';end if;
 if (select count(*) from mentorship_private.bookings where student_id=s and status='confirmed' and ends_at>now())>=5 then raise exception 'Upcoming booking limit reached' using errcode='54000';end if;
 insert into mentorship_private.bookings(student_id,mentor_id,service_id,starts_at,ends_at,buffer_minutes,mentor_name,session_title,price_paise,notes,analytics_consent,consent_at,mentor_account_id,request_id)
 values(s,m.id,v.id,p_start,p_start+make_interval(mins=>v.duration_minutes),m.buffer_minutes,m.name,v.title,v.price_paise,nullif(btrim(p_notes),''),coalesce(p_consent,false) and m.account_id is not null,case when p_consent and m.account_id is not null then now() end,m.account_id,p_request_id) returning id into bid;
 perform mentorship_private.record_event(bid,'confirmed');
 return bid;
end $$;
create function public.student_mentor_bookings(p_page integer default 1) returns jsonb language plpgsql security definer set search_path='' as $$
declare s uuid:=question_report_private.require_student();
begin
 return coalesce((select jsonb_agg(to_jsonb(x)) from (select b.id,b.mentor_id,b.mentor_name,b.service_id,b.session_title,b.starts_at,b.ends_at,b.status,b.price_paise,b.paid_paise,b.payment_status,b.refund_status,b.analytics_consent,b.notes,b.cancelled_reason,m.photo_path,(b.status='confirmed' and b.meeting_url is not null and now() between b.starts_at-interval '10 minutes' and b.ends_at) join_available,exists(select 1 from mentorship_private.reviews r where r.booking_id=b.id) reviewed from mentorship_private.bookings b join mentorship_private.mentors m on m.id=b.mentor_id where b.student_id=s order by b.starts_at desc,b.id limit 50 offset (least(greatest(coalesce(p_page,1),1),1000000)::bigint-1)*50) x),'[]');
end $$;
create function public.student_mentor_join(p_booking_id uuid) returns text language plpgsql security definer set search_path='' as $$
declare s uuid:=question_report_private.require_student();link text;
begin
 select meeting_url into link from mentorship_private.bookings where id=p_booking_id and student_id=s and status='confirmed' and now() between starts_at-interval '10 minutes' and ends_at;
 if link is null then raise exception 'Meeting not available' using errcode='42501';end if;
 return link;
end $$;
create function public.student_mentor_consent(p_booking_id uuid,p_consent boolean) returns boolean language plpgsql security definer set search_path='' as $$
declare s uuid:=question_report_private.require_student();
begin
 update mentorship_private.bookings b set analytics_consent=coalesce(p_consent,false),consent_at=case when p_consent then now() end,updated_at=now() where b.id=p_booking_id and b.student_id=s and (not coalesce(p_consent,false) or (b.status='confirmed' and b.ends_at>now() and exists(select 1 from mentorship_private.mentors m where m.id=b.mentor_id and m.account_id=b.mentor_account_id and m.account_id is not null)));
 if not found then return false;end if;
 perform mentorship_private.record_event(p_booking_id,'consent_changed',jsonb_build_object('consent',coalesce(p_consent,false)));return true;
end $$;
create function public.student_mentor_change(p_booking_id uuid,p_action text,p_new_start timestamptz default null,p_reason text default null) returns boolean language plpgsql security definer set search_path='' as $$
declare s uuid:=question_report_private.require_student(); b mentorship_private.bookings%rowtype;v mentorship_private.services%rowtype;m mentorship_private.mentors%rowtype;
begin
 if p_action is null or p_action not in ('cancel','reschedule') or length(coalesce(p_reason,''))>500 then raise exception 'Invalid action' using errcode='22023';end if;
 perform pg_advisory_xact_lock(hashtextextended('mentorship-student:'||s::text,0));
 select * into b from mentorship_private.bookings where id=p_booking_id and student_id=s;
 if not found then raise exception 'Booking unavailable' using errcode='42501';end if;
 perform pg_advisory_xact_lock(hashtextextended('mentor:'||b.mentor_id::text,0));
 select * into b from mentorship_private.bookings where id=p_booking_id and student_id=s for update;
 if b.status<>'confirmed' or b.price_paise<>0 or b.starts_at<=now()+interval '1 hour' then raise exception 'Contact support to change this booking' using errcode='22023';end if;
 if p_action='cancel' then
 update mentorship_private.bookings set status='cancelled',cancelled_reason=coalesce(nullif(btrim(p_reason),''),'Student cancellation'),meeting_url=null,analytics_consent=false,updated_at=now() where id=b.id;
 perform mentorship_private.record_event(b.id,'cancelled');
 else
 select * into v from mentorship_private.services where id=b.service_id and active;
 select * into m from mentorship_private.mentors where id=b.mentor_id;
 if v.id is null or v.price_paise<>b.price_paise or v.duration_minutes<>extract(epoch from b.ends_at-b.starts_at)/60 or not mentorship_private.slot_available(b.mentor_id,b.service_id,p_new_start,b.id) then raise exception 'New slot unavailable' using errcode='22023';end if;
 if exists(select 1 from mentorship_private.bookings x where x.student_id=s and x.id<>b.id and (x.status='confirmed' or (x.status='held' and x.hold_expires_at>now())) and x.starts_at<p_new_start+make_interval(mins=>v.duration_minutes) and x.ends_at>p_new_start) then raise exception 'Overlapping booking' using errcode='22023';end if;
 update mentorship_private.bookings set starts_at=p_new_start,ends_at=p_new_start+make_interval(mins=>v.duration_minutes),buffer_minutes=m.buffer_minutes,meeting_url=null,updated_at=now() where id=b.id;
 perform mentorship_private.record_event(b.id,'rescheduled',jsonb_build_object('previous_start',b.starts_at,'new_start',p_new_start));
 end if;return true;
end $$;
create function public.admin_mentor_booking_list(p_status text default 'all',p_page integer default 1) returns jsonb language plpgsql security definer set search_path='' as $$
begin
 perform question_report_private.require_admin();
 return coalesce((select jsonb_agg(to_jsonb(x)) from (select b.*,p.full_name student_name from mentorship_private.bookings b join public.profiles p on p.id=b.student_id where p_status='all' or b.status=p_status order by b.starts_at desc,b.id limit 50 offset (least(greatest(coalesce(p_page,1),1),1000000)::bigint-1)*50) x),'[]');
end $$;
create function public.admin_mentor_booking_action(p_booking_id uuid,p_action text,p_value text default null) returns boolean language plpgsql security definer set search_path='' as $$
declare b mentorship_private.bookings%rowtype;
begin
 perform question_report_private.require_admin();
 select * into b from mentorship_private.bookings where id=p_booking_id;if not found then return false;end if;
 perform pg_advisory_xact_lock(hashtextextended('mentorship-student:'||b.student_id::text,0));
 perform pg_advisory_xact_lock(hashtextextended('mentor:'||b.mentor_id::text,0));
 select * into b from mentorship_private.bookings where id=p_booking_id for update;
 if b.status<>'confirmed' then raise exception 'Booking not confirmed' using errcode='22023';end if;
 if p_action='meeting' then
 if p_value is null or length(p_value)>500 or p_value !~ '^https://(meet[.]google[.]com/[a-z]{3}-[a-z]{4}-[a-z]{3}|([a-z0-9-]+[.])?zoom[.]us/j/[0-9]+([?]pwd=[A-Za-z0-9_.%~-]+)?)$' or b.ends_at<=now() then raise exception 'Invalid meeting link' using errcode='22023';end if;
 update mentorship_private.bookings set meeting_url=p_value,updated_at=now() where id=b.id;
 perform mentorship_private.record_event(b.id,'meeting_ready');
 elsif p_action='cancel' then
 if length(coalesce(btrim(p_value),'')) not between 1 and 500 then raise exception 'Cancellation reason required' using errcode='22023';end if;
 update mentorship_private.bookings set status='cancelled',cancelled_reason=btrim(p_value),refund_status=case when paid_paise>0 then 'pending' else 'not_required' end,meeting_url=null,analytics_consent=false,updated_at=now() where id=b.id;
 perform mentorship_private.record_event(b.id,'cancelled');
 elsif p_action in ('completed','no_show') and b.ends_at<=now() then
 update mentorship_private.bookings set status=p_action,meeting_url=null,updated_at=now() where id=b.id;
 perform mentorship_private.record_event(b.id,p_action);
 else raise exception 'Invalid booking action' using errcode='22023';end if;
 insert into public.admin_audit_logs(admin_id,action,entity_type,entity_id,details) values(auth.uid(),'mentorship_booking_'||p_action,'mentorship_booking',b.id,'{}');
 return true;
end $$;
create function public.student_mentor_review(p_booking_id uuid,p_rating integer,p_body text default null) returns boolean language plpgsql security definer set search_path='' as $$
declare s uuid:=question_report_private.require_student();
begin
 if not exists(select 1 from mentorship_private.bookings where id=p_booking_id and student_id=s and status='completed') then raise exception 'Review unavailable' using errcode='42501';end if;
 insert into mentorship_private.reviews(booking_id,rating,body) values(p_booking_id,p_rating,nullif(btrim(p_body),'')) on conflict(booking_id) do nothing;
 return found;
end $$;
create function public.admin_mentor_review_list(p_page integer default 1) returns jsonb language plpgsql security definer set search_path='' as $$
begin
 perform question_report_private.require_admin();
 return coalesce((select jsonb_agg(to_jsonb(x)) from (select r.*,b.mentor_id,b.mentor_name from mentorship_private.reviews r join mentorship_private.bookings b on b.id=r.booking_id order by r.created_at desc,r.booking_id limit 50 offset (least(greatest(coalesce(p_page,1),1),1000000)::bigint-1)*50) x),'[]');
end $$;
create function public.admin_mentor_review_state(p_booking_id uuid,p_state text) returns boolean language plpgsql security definer set search_path='' as $$
begin
 perform question_report_private.require_admin();
 if p_state is null or p_state not in ('published','hidden') then raise exception 'Invalid review state' using errcode='22023';end if;
 update mentorship_private.reviews set state=p_state where booking_id=p_booking_id;if not found then return false;end if;
 insert into public.admin_audit_logs(admin_id,action,entity_type,entity_id,details) values(auth.uid(),'mentorship_review_moderated','mentorship_booking',p_booking_id,jsonb_build_object('state',p_state));return true;
end $$;
revoke all on function public.student_mentor_slots(uuid,date,integer),public.student_mentor_book(uuid,timestamptz,uuid,text,boolean),public.student_mentor_bookings(integer),public.student_mentor_join(uuid),public.student_mentor_consent(uuid,boolean),public.student_mentor_change(uuid,text,timestamptz,text),public.admin_mentor_booking_list(text,integer),public.admin_mentor_booking_action(uuid,text,text),public.student_mentor_review(uuid,integer,text),public.admin_mentor_review_list(integer),public.admin_mentor_review_state(uuid,text) from public,anon,authenticated;
grant execute on function public.student_mentor_slots(uuid,date,integer),public.student_mentor_book(uuid,timestamptz,uuid,text,boolean),public.student_mentor_bookings(integer),public.student_mentor_join(uuid),public.student_mentor_consent(uuid,boolean),public.student_mentor_change(uuid,text,timestamptz,text),public.admin_mentor_booking_list(text,integer),public.admin_mentor_booking_action(uuid,text,text),public.student_mentor_review(uuid,integer,text),public.admin_mentor_review_list(integer),public.admin_mentor_review_state(uuid,text) to authenticated;

