-- Controlled display edits for automatic and already-published popups.
create function public.admin_notification_display(p_id uuid,p_data jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare m notification_private.messages%rowtype; img text; ch text[]; exp timestamptz;
begin
 perform question_report_private.require_admin();
 if jsonb_typeof(p_data) is distinct from 'object' then raise exception 'Invalid display options' using errcode='22023';end if;
 select * into m from notification_private.messages where id=p_id for update;
 if not found or m.state='archived' then raise exception 'Announcement unavailable' using errcode='P0002';end if;
 img:=case when p_data?'image_path' then nullif(p_data->>'image_path','') else m.image_path end;
 if img is not null and not exists(select 1 from storage.objects o where o.bucket_id='announcement-images' and o.name=img and o.archived_at is null and not coalesce(o.is_delete_marker,false) and o.metadata->>'mimetype' in ('image/jpeg','image/png','image/webp') and case when o.metadata->>'size' ~ '^[0-9]{1,9}$' then (o.metadata->>'size')::bigint between 1 and 2097152 else false end) then raise exception 'Announcement image missing or invalid' using errcode='22023';end if;
 ch:=m.channels;
 if p_data?'channels' then select coalesce(array_agg(distinct x),'{}'::text[]) into ch from jsonb_array_elements_text(p_data->'channels') x;end if;
 exp:=case when p_data?'expires_at' then nullif(p_data->>'expires_at','')::timestamptz else m.expires_at end;
 update notification_private.messages set image_path=img,image_alt=case when img is null then null when p_data?'image_alt' then nullif(p_data->>'image_alt','') else image_alt end,channels=ch,pinned=coalesce((p_data->>'pinned')::boolean,pinned),popup_frequency=coalesce(p_data->>'popup_frequency',popup_frequency),priority=coalesce(p_data->>'priority',priority),expires_at=exp,updated_at=now() where id=p_id returning * into m;
 insert into public.admin_audit_logs(admin_id,action,entity_type,entity_id,details) values(auth.uid(),'notification_display_updated','notification',p_id,jsonb_build_object('channels',ch,'image_attached',img is not null));
 return jsonb_build_object('id',p_id,'channels',m.channels,'image_path',m.image_path);
end $$;
revoke all on function public.admin_notification_display(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.admin_notification_display(uuid,jsonb) to authenticated;
-- Internal automatic events run in bounded batches; no external provider calls.
select cron.schedule('mockbuddy-notification-engine','*/5 * * * *','select notification_private.tick();');

