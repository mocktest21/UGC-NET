-- Draft-only deletion, routed through an authenticated admin RPC.
revoke delete on public.exams from public, anon, authenticated;

create function public.admin_delete_draft_exam(p_exam_id uuid,p_confirm_code text)
returns uuid language plpgsql security definer set search_path='' as $$
declare e public.exams%rowtype; v_papers bigint; v_stages bigint;
begin
 if auth.uid() is null or not public.is_mockmaster_admin() then
  raise exception 'Administrator access required' using errcode='42501';
 end if;
 select * into e from public.exams where id=p_exam_id for update;
 if not found then raise exception 'Examination not found'; end if;
 if e.is_active or e.engine_ready then raise exception 'Only unpublished draft examinations can be deleted'; end if;
 if p_confirm_code is distinct from e.code then raise exception 'Examination confirmation code does not match'; end if;
 -- Lock parents of dependent rows before checking for links.
 perform 1 from public.papers where exam_id=e.id for update;
 perform 1 from public.subjects where exam_id=e.id for update;
 if exists(select 1 from public.questions where exam_id=e.id)
 or exists(select 1 from public.tests where exam_id=e.id)
 or exists(select 1 from public.student_exam_preferences pref where pref.exam_id=e.id or pref.selected_subject_id in (select id from public.subjects where exam_id=e.id))
 or exists(select 1 from public.subject_exam_schedules sc join public.subjects s on s.id=sc.subject_id where s.exam_id=e.id)
 then raise exception 'This draft has linked questions, tests, student preferences or exam dates. Deletion is blocked to protect existing data.'; end if;
 select count(*) into v_papers from public.papers where exam_id=e.id;
 select count(*) into v_stages from public.exam_stages where exam_id=e.id;
 -- Papers must be removed first because the stage foreign key is RESTRICT.
 -- Existing FK checks also reject deletion if additional dependent records exist.
 delete from public.papers where exam_id=e.id;
 delete from public.exams where id=e.id;
 insert into public.admin_audit_logs(admin_id,action,entity_type,entity_id,details)
 values(auth.uid(),'delete_draft_exam','exam',e.id,jsonb_build_object('code',e.code,'name',e.name,'papers_removed',v_papers,'stages_removed',v_stages));
 return e.id;
end;$$;
revoke all on function public.admin_delete_draft_exam(uuid,text) from public,anon,authenticated;
grant execute on function public.admin_delete_draft_exam(uuid,text) to authenticated;
