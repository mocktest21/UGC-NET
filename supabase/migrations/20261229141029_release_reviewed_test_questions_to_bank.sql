
-- Confirmed release of imported bank questions: never approve content that changed after review.
create or replace function public.admin_release_imported_test_questions(p_test_id uuid,p_publish boolean default false)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid();t public.tests%rowtype;receipt jsonb;item record;n integer:=0;
begin
 if actor is null or not public.is_mockmaster_admin() then raise exception 'Admin access required' using errcode='42501';end if;
 if p_publish is null then raise exception 'Invalid release action';end if;
 select * into t from public.tests where id=p_test_id and creation_type='admin' for update;
 if not found then raise exception 'Test unavailable';end if;
 if t.mode='live' and (p_publish or t.ends_at is null or t.ends_at>now()) then raise exception 'Live questions may be released only after the published window closes';end if;
 select details into receipt from public.admin_audit_logs where entity_type='test' and entity_id=t.id and action='test_excel_draft_created' order by id desc limit 1;
 if not found or jsonb_typeof(receipt->'new_question_ids') is distinct from 'array' then raise exception 'This test has no tracked Excel import receipt';end if;
 if p_publish then
  if t.status<>'draft' then raise exception 'Only draft tests can be published';end if;
  perform public.admin_publish_test(t.id);
 elsif t.status<>'published' then raise exception 'Publish the test before releasing imported questions';end if;
 for item in
  select q.id,q.status,tq.question_version_id,k.current_version_id
  from public.test_questions tq join public.questions q on q.id=tq.question_id left join public.question_answer_keys k on k.question_id=q.id
  where tq.test_id=t.id and receipt->'new_question_ids' @> jsonb_build_array(q.id)
  order by q.id for update of q
 loop
  if item.status='archived' or item.current_version_id is distinct from item.question_version_id then raise exception 'An imported question was changed or archived. Review it in the bank instead';end if;
  if item.status='draft' then perform public.admin_set_question_status(item.id,'in_review');end if;
  if item.status<>'approved' then perform public.admin_set_question_status(item.id,'approved');n:=n+1;end if;
 end loop;
 insert into public.admin_audit_logs(admin_id,action,entity_type,entity_id,details) values(actor,'imported_test_questions_released','test',t.id,jsonb_build_object('approved',n,'published_with_release',p_publish));
 return jsonb_build_object('approved',n,'test_id',t.id,'published',true);
end $$;
revoke all on function public.admin_release_imported_test_questions(uuid,boolean) from public,anon;
grant execute on function public.admin_release_imported_test_questions(uuid,boolean) to authenticated;

-- Read only the receipt flag for admin assessment actions; do not expose answer keys.
create or replace function public.admin_imported_test_release_status(p_test_ids uuid[])
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid();result jsonb;
begin
 if actor is null or not public.is_mockmaster_admin() then raise exception 'Admin access required' using errcode='42501';end if;
 if coalesce(cardinality(p_test_ids),0)>300 then raise exception 'Too many test IDs';end if;
 select coalesce(jsonb_object_agg(x.entity_id::text,jsonb_build_object('imported',true,'pending',x.pending)),'{}'::jsonb) into result from (
  select a.entity_id,count(distinct q.id) filter(where q.status in ('draft','in_review') and k.current_version_id=tq.question_version_id) pending
  from public.admin_audit_logs a join public.tests t on t.id=a.entity_id
  left join public.test_questions tq on tq.test_id=t.id and a.details->'new_question_ids' @> jsonb_build_array(tq.question_id)
  left join public.questions q on q.id=tq.question_id left join public.question_answer_keys k on k.question_id=q.id
  where a.action='test_excel_draft_created' and a.entity_type='test' and a.entity_id=any(p_test_ids)
  group by a.entity_id
 ) x;
 return result;
end $$;
revoke all on function public.admin_imported_test_release_status(uuid[]) from public,anon;
grant execute on function public.admin_imported_test_release_status(uuid[]) to authenticated;
