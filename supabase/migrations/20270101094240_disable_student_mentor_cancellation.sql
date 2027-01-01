-- Applied to MockMaster on 2027-01-01. Keep admin cancellation and student rescheduling.
DO $migration$
DECLARE
  definition text;
  old_guard text := 'if p_action is null or p_action not in (''cancel'',''reschedule'') or length(coalesce(p_reason,''''))>500 then raise exception ''Invalid action'' using errcode=''22023'';end if;';
  new_guard text := 'if p_action = ''cancel'' then raise exception ''Self-service cancellation is unavailable. Contact Mock Buddy support.'' using errcode=''42501'';end if;
 if p_action is null or p_action <> ''reschedule'' or length(coalesce(p_reason,''''))>500 then raise exception ''Invalid action'' using errcode=''22023'';end if;';
BEGIN
  SELECT pg_get_functiondef('public.student_mentor_change(uuid,text,timestamptz,text)'::regprocedure) INTO definition;
  IF position(new_guard in definition) > 0 THEN RETURN; END IF;
  IF position(old_guard in definition) = 0 THEN RAISE EXCEPTION 'Unexpected student booking function definition'; END IF;
  EXECUTE replace(definition,old_guard,new_guard);
END
$migration$;
