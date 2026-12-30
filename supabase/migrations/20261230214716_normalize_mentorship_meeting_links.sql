create or replace function mentorship_private.normalize_meeting_url(p_url text)
returns text language plpgsql immutable set search_path='' as $$
declare v text:=regexp_replace(coalesce(p_url,''),'^[[:space:]]+|[[:space:]]+$','','g');
begin
 if v ~* '^(meet[.]google[.]com|([a-z0-9-]+[.])?zoom[.]us)/' then v:='https://'||v;end if;
 if length(v)>500 or v !~* '^https://(meet[.]google[.]com/([a-z]{3}-[a-z]{4}-[a-z]{3}|lookup/[a-z0-9_-]+)|([a-z0-9-]+[.])?zoom[.]us/(j/[0-9]+|my/[a-z0-9_.-]+|wc/join/[0-9]+))/?([?][a-z0-9._~%+&=,-]+)?$' then return null;end if;
 return 'https://'||substring(v from 9);
end $$;
revoke all on function mentorship_private.normalize_meeting_url(text) from public,anon,authenticated;
CREATE OR REPLACE FUNCTION public.admin_mentor_booking_action(p_booking_id uuid, p_action text, p_value text DEFAULT NULL::text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare b mentorship_private.bookings%rowtype; normalized text;
begin
 perform question_report_private.require_admin();
 select * into b from mentorship_private.bookings where id=p_booking_id;if not found then return false;end if;
 perform pg_advisory_xact_lock(hashtextextended('mentorship-student:'||b.student_id::text,0));
 perform pg_advisory_xact_lock(hashtextextended('mentor:'||b.mentor_id::text,0));
 select * into b from mentorship_private.bookings where id=p_booking_id for update;
 if b.status<>'confirmed' then raise exception 'Booking not confirmed' using errcode='22023';end if;
 if p_action='meeting' then
 if b.ends_at<=now() then raise exception 'Session has ended; meeting link cannot be updated' using errcode='22023';end if;
 normalized:=mentorship_private.normalize_meeting_url(p_value);
 if normalized is null then raise exception 'Enter a valid Google Meet or Zoom join link (not an invitation message)' using errcode='22023';end if;
 update mentorship_private.bookings set meeting_url=normalized,updated_at=now() where id=b.id;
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
end $function$
;
;
