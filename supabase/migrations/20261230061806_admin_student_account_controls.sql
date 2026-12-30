-- Student account controls; no student records are changed by this migration.
create or replace function student_admin_private.session_allowed()
returns boolean language sql stable security definer set search_path='' as $$
 select auth.uid() is not null and exists (
   select 1 from auth.users u join auth.sessions s on s.user_id=u.id
   where u.id=auth.uid() and s.id::text=auth.jwt()->>'session_id'
     and (u.banned_until is null or u.banned_until<=now())
     and (s.not_after is null or s.not_after>now())
 );
$$;
revoke all on function student_admin_private.session_allowed() from public,anon,authenticated,service_role;
grant usage on schema student_admin_private to anon,authenticated,service_role;
grant execute on function student_admin_private.session_allowed() to authenticated;
create or replace function student_admin_private.enforce_active_session()
returns void language plpgsql security invoker set search_path='' as $$
begin
 if current_user='authenticated' and not student_admin_private.session_allowed() then
   raise exception 'Account or session unavailable. Please sign in again.' using errcode='42501';
 end if;
end $$;
revoke all on function student_admin_private.enforce_active_session() from public,anon,authenticated,service_role;
grant execute on function student_admin_private.enforce_active_session() to anon,authenticated,service_role;
alter role authenticator set pgrst.db_pre_request='student_admin_private.enforce_active_session';
notify pgrst,'reload config';

-- Storage requests bypass PostgREST. Restrictive policy preserves existing grants.
create policy "Active student session required for question images" on storage.objects
as restrictive for all to authenticated
using (bucket_id<>'Question Image' or (select student_admin_private.session_allowed()))
with check (bucket_id<>'Question Image' or (select student_admin_private.session_allowed()));

-- Only the trusted Edge Function uses these RPCs. Caller identity is verified by Auth
-- before the service-role client supplies the actor ID.
create or replace function public.admin_student_account_begin(
 p_actor uuid,p_student uuid,p_action text,p_request uuid,p_reason text default null
) returns jsonb language plpgsql security definer set search_path='' as $$
declare target_email text; target_banned timestamptz; audit_id bigint;
begin
 if p_action is null or p_action not in ('suspend','reactivate','reset_password') or p_request is null then raise exception 'Invalid account action' using errcode='22023'; end if;
 if p_actor is null or p_student is null or p_actor=p_student or not exists(
 select 1 from auth.users u where u.id=p_actor and u.raw_app_meta_data->>'role'='admin' and (u.banned_until is null or u.banned_until<=now())
 ) then raise exception 'Administrator access required' using errcode='42501'; end if;
 select u.email,u.banned_until into target_email,target_banned from auth.users u join public.profiles p on p.id=u.id
 where u.id=p_student and coalesce(u.raw_app_meta_data->>'role','student')='student' and not u.is_anonymous;
 if not found then raise exception 'Student not found' using errcode='P0002'; end if;
 if p_action='suspend' and (p_reason is null or length(btrim(p_reason)) not between 1 and 500) then raise exception 'Suspension reason required (1–500 characters)' using errcode='22023'; end if;
 if p_reason is not null and length(p_reason)>500 then raise exception 'Reason too long' using errcode='22023'; end if;
 if p_action='reset_password' and (target_email is null or target_banned>now()) then raise exception 'Password reset unavailable for this account' using errcode='22023'; end if;
 perform pg_advisory_xact_lock(hashtextextended('student-account:'||p_student::text,0));
 if exists(select 1 from public.admin_audit_logs l where l.entity_type='student' and l.entity_id=p_student and l.action like 'student_account_%_requested' and l.created_at>now()-interval '30 seconds' and not exists(select 1 from public.admin_audit_logs f where f.entity_type='student' and f.entity_id=p_student and f.details->>'request_id'=l.details->>'request_id' and f.action in ('student_account_completed','student_account_failed'))) then
  raise exception 'Another account action is in progress' using errcode='55P03';
 end if;
 if p_action='reset_password' and exists(select 1 from public.admin_audit_logs l where l.entity_type='student' and l.entity_id=p_student and l.action='student_account_reset_password_requested' and l.created_at>now()-interval '60 seconds') then
  raise exception 'Password reset cooldown; try again later' using errcode='55P03';
 end if;
 insert into public.admin_audit_logs(admin_id,action,entity_type,entity_id,details)
 values(p_actor,'student_account_'||p_action||'_requested','student',p_student,jsonb_build_object('request_id',p_request,'reason',nullif(btrim(p_reason),''))) returning id into audit_id;
 return jsonb_build_object('audit_id',audit_id,'email',target_email,'suspended',coalesce(target_banned>now(),false));
end $$;
revoke all on function public.admin_student_account_begin(uuid,uuid,text,uuid,text) from public,anon,authenticated;
grant execute on function public.admin_student_account_begin(uuid,uuid,text,uuid,text) to service_role;

create or replace function public.admin_student_account_finish(p_actor uuid,p_student uuid,p_request uuid,p_success boolean)
returns void language plpgsql security definer set search_path='' as $$
begin
 if p_success is null or not exists(select 1 from public.admin_audit_logs l where l.admin_id=p_actor and l.entity_id=p_student and l.entity_type='student' and l.details->>'request_id'=p_request::text and l.action in ('student_account_suspend_requested','student_account_reactivate_requested','student_account_reset_password_requested')) then raise exception 'Unknown account operation' using errcode='22023'; end if;
 perform pg_advisory_xact_lock(hashtextextended('student-account:'||p_student::text,0));
 if not exists(select 1 from public.admin_audit_logs l where l.admin_id=p_actor and l.entity_id=p_student and l.entity_type='student' and l.details->>'request_id'=p_request::text and l.action in ('student_account_completed','student_account_failed')) then
 insert into public.admin_audit_logs(admin_id,action,entity_type,entity_id,details)
 values(p_actor,case when p_success then 'student_account_completed' else 'student_account_failed' end,'student',p_student,jsonb_build_object('request_id',p_request));
 end if;
end $$;
revoke all on function public.admin_student_account_finish(uuid,uuid,uuid,boolean) from public,anon,authenticated;
grant execute on function public.admin_student_account_finish(uuid,uuid,uuid,boolean) to service_role;

-- Export is intentionally paginated and uses exactly the same authorization/filtering.
create or replace function public.admin_student_export(p_search text default '',p_exam_id uuid default null,p_status text default 'all',p_joined_after timestamptz default null,p_page integer default 1)
returns jsonb language sql security invoker set search_path='' as $$
 select public.admin_student_directory(p_search,p_exam_id,p_status,p_joined_after,p_page,200);
$$;
revoke all on function public.admin_student_export(text,uuid,text,timestamptz,integer) from public,anon;
grant execute on function public.admin_student_export(text,uuid,text,timestamptz,integer) to authenticated;

