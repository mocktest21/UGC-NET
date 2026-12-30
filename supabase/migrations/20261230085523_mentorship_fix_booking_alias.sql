CREATE OR REPLACE FUNCTION public.student_mentor_book(p_service_id uuid, p_start timestamp with time zone, p_request_id uuid, p_notes text DEFAULT NULL::text, p_consent boolean DEFAULT false)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
 if exists(select 1 from mentorship_private.bookings existing where existing.student_id=s and (existing.status='confirmed' or (existing.status='held' and existing.hold_expires_at>now())) and existing.starts_at<p_start+make_interval(mins=>v.duration_minutes) and existing.ends_at>p_start) then raise exception 'Overlapping booking' using errcode='22023';end if;
 if (select count(*) from mentorship_private.bookings where student_id=s and status='confirmed' and ends_at>now())>=5 then raise exception 'Upcoming booking limit reached' using errcode='54000';end if;
 insert into mentorship_private.bookings(student_id,mentor_id,service_id,starts_at,ends_at,buffer_minutes,mentor_name,session_title,price_paise,notes,analytics_consent,consent_at,mentor_account_id,request_id)
 values(s,m.id,v.id,p_start,p_start+make_interval(mins=>v.duration_minutes),m.buffer_minutes,m.name,v.title,v.price_paise,nullif(btrim(p_notes),''),coalesce(p_consent,false) and m.account_id is not null,case when p_consent and m.account_id is not null then now() end,m.account_id,p_request_id) returning id into bid;
 perform mentorship_private.record_event(bid,'confirmed');
 return bid;
end $function$
;

