create function public.admin_mentor_reschedule(p_booking_id uuid,p_new_start timestamptz,p_reason text) returns boolean language plpgsql security definer set search_path='' as $$
declare b mentorship_private.bookings%rowtype;v mentorship_private.services%rowtype;m mentorship_private.mentors%rowtype;
begin
 perform question_report_private.require_admin();
 if length(coalesce(btrim(p_reason),'')) not between 1 and 500 then raise exception 'Reschedule reason required' using errcode='22023';end if;
 select * into b from mentorship_private.bookings where id=p_booking_id;
 if not found then return false;end if;
 perform pg_advisory_xact_lock(hashtextextended('mentorship-student:'||b.student_id::text,0));
 perform pg_advisory_xact_lock(hashtextextended('mentor:'||b.mentor_id::text,0));
 select * into b from mentorship_private.bookings where id=p_booking_id for update;
 if b.status<>'confirmed' or b.price_paise<>0 or b.starts_at<=now() then raise exception 'Booking cannot be rescheduled' using errcode='22023';end if;
 select * into v from mentorship_private.services where id=b.service_id and active;
 select * into m from mentorship_private.mentors where id=b.mentor_id;
 if v.id is null or v.price_paise<>b.price_paise or v.duration_minutes<>extract(epoch from b.ends_at-b.starts_at)/60 or not mentorship_private.slot_available(b.mentor_id,b.service_id,p_new_start,b.id) then raise exception 'New slot unavailable' using errcode='22023';end if;
 if exists(select 1 from mentorship_private.bookings x where x.student_id=b.student_id and x.id<>b.id and (x.status='confirmed' or (x.status='held' and x.hold_expires_at>now())) and x.starts_at<p_new_start+make_interval(mins=>v.duration_minutes) and x.ends_at>p_new_start) then raise exception 'Overlapping booking' using errcode='22023';end if;
 update mentorship_private.bookings set starts_at=p_new_start,ends_at=p_new_start+make_interval(mins=>v.duration_minutes),buffer_minutes=m.buffer_minutes,meeting_url=null,updated_at=now() where id=b.id;
 perform mentorship_private.record_event(b.id,'rescheduled',jsonb_build_object('previous_start',b.starts_at,'new_start',p_new_start,'reason',btrim(p_reason)));
 insert into public.admin_audit_logs(admin_id,action,entity_type,entity_id,details) values(auth.uid(),'mentorship_booking_rescheduled','mentorship_booking',b.id,jsonb_build_object('reason',btrim(p_reason),'previous_start',b.starts_at,'new_start',p_new_start));
 return true;
end $$;
revoke all on function public.admin_mentor_reschedule(uuid,timestamptz,text) from public,anon,authenticated;
grant execute on function public.admin_mentor_reschedule(uuid,timestamptz,text) to authenticated;
create function mentorship_private.invalidate_reminders() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.starts_at is distinct from old.starts_at or new.status is distinct from old.status and new.status<>'confirmed' then
 update notification_private.messages set state='archived',updated_at=now() where event_key like 'mentorship-reminder:'||old.id::text||':%' and state='published';
 end if;
 return new;
end $$;
revoke all on function mentorship_private.invalidate_reminders() from public,anon,authenticated;
create trigger mentorship_invalidate_old_reminders after update of starts_at,status on mentorship_private.bookings for each row execute function mentorship_private.invalidate_reminders();

