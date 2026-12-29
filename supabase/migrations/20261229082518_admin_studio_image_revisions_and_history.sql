
-- Admin-only version history. No changes to existing versions or test snapshots.
create or replace function public.admin_question_studio_history(p_question_id uuid,p_page integer default 0)
returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb;
begin
 if auth.uid() is null or not public.is_mockmaster_admin() then raise exception 'Admin access required' using errcode='42501'; end if;
 if p_page is null or p_page<0 or p_page>10000 then raise exception 'Invalid page';end if;
 select jsonb_build_object('question_id',q.id,'question_key',q.question_key,'status',q.status,'updated_at',q.updated_at,'current_version_id',k.current_version_id,
 'total',(select count(*) from public.question_versions where question_id=q.id),
 'current',(select to_jsonb(v)||jsonb_build_object('answer_key',vk.answer_key) from public.question_versions v left join public.question_version_answer_keys vk on vk.question_version_id=v.id where v.id=k.current_version_id and v.question_id=q.id),
 'versions',coalesce((select jsonb_agg(to_jsonb(vr) order by version_number desc) from (select v.id,v.version_number,v.created_at,v.prompt,v.options,v.stimulus,v.explanation,v.default_marks,v.default_negative_marks,v.question_type,vk.answer_key from public.question_versions v left join public.question_version_answer_keys vk on vk.question_version_id=v.id where v.question_id=q.id order by v.version_number desc limit 20 offset p_page*20) vr),'[]'::jsonb))
 into result from public.questions q join public.question_answer_keys k on k.question_id=q.id where q.id=p_question_id;
 if result is null or result->'current'='null'::jsonb then raise exception 'Question or current version unavailable';end if;
 return result;
end $$;
revoke all on function public.admin_question_studio_history(uuid,integer) from public,anon;
grant execute on function public.admin_question_studio_history(uuid,integer) to authenticated;

-- Uploaded Studio objects use fresh immutable paths. Restrictive policies are
-- limited to the new prefix; legacy storage and student reads remain unchanged.
create policy "Studio images validated insert" on storage.objects as restrictive for insert to authenticated
with check (bucket_id<>'Question Image' or name not like 'studio/%' or (
 public.is_mockmaster_admin() and name ~ '^studio/[0-9a-f-]{36}/[0-9a-f-]{36}\.(png|jpg|webp)$'
 and coalesce(metadata->>'mimetype','') in ('image/png','image/jpeg','image/webp')
 and case when coalesce(metadata->>'size','') ~ '^[0-9]{1,9}$' then (metadata->>'size')::bigint between 1 and 5242880 else false end
));
create policy "Studio images immutable update" on storage.objects as restrictive for update to authenticated
using (bucket_id<>'Question Image' or name not like 'studio/%')
with check (bucket_id<>'Question Image' or name not like 'studio/%');
create policy "Studio images immutable delete" on storage.objects as restrictive for delete to authenticated
using (bucket_id<>'Question Image' or name not like 'studio/%');

create or replace function public.admin_question_studio_revision(p_question_id uuid,p_expected_version uuid,p_expected_updated_at timestamptz,p_action text,p_payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 actor uuid:=auth.uid(); q public.questions%rowtype; k public.question_answer_keys%rowtype; v public.question_versions%rowtype; oldv public.question_versions%rowtype;
 keyrow public.question_version_answer_keys%rowtype; new_vid uuid; current_number integer;
 prompt jsonb; opts jsonb; stim jsonb; exp jsonb; med jsonb; rules jsonb; ans jsonb; keyrules jsonb; marks numeric; neg numeric;
 slot text; container jsonb; arr jsonb; nextarr jsonb; asset jsonb; path text; oldpath text; idx integer; mode text; label text; width_px integer; height_px integer; object_meta jsonb; target_id uuid;
begin
 if actor is null or not public.is_mockmaster_admin() then raise exception 'Admin access required' using errcode='42501';end if;
 if p_action is null or p_action not in ('image','restore') or jsonb_typeof(p_payload) is distinct from 'object' then raise exception 'Invalid revision request';end if;
 select * into q from public.questions where id=p_question_id for update;
 if not found then raise exception 'Question not found';end if;
 if q.status='archived' then raise exception 'Restore archived question to draft before editing';end if;
 select * into k from public.question_answer_keys where question_id=q.id;
 if not found then raise exception 'Current answer key unavailable';end if;
 if k.current_version_id is distinct from p_expected_version or q.updated_at is distinct from p_expected_updated_at then raise exception 'Question changed; refresh before saving';end if;
 select * into v from public.question_versions where id=k.current_version_id and question_id=q.id;
 if not found then raise exception 'Current version unavailable';end if;
 select max(version_number) into current_number from public.question_versions where question_id=q.id;
 if current_number is distinct from v.version_number then raise exception 'Current version pointer requires review';end if;
 prompt:=v.prompt;opts:=v.options;stim:=v.stimulus;exp:=v.explanation;med:=v.media;rules:=v.evaluation_rules;ans:=k.answer_key;keyrules:=k.evaluation_rules;marks:=v.default_marks;neg:=v.default_negative_marks;
 if p_action='restore' then
  target_id:=(p_payload->>'version_id')::uuid;
  if target_id is null or target_id=v.id then raise exception 'Select a previous version';end if;
  select * into oldv from public.question_versions where id=target_id and question_id=q.id and version_number<v.version_number and question_type=q.question_type;
  if not found then raise exception 'Previous version not found or incompatible';end if;
  select * into keyrow from public.question_version_answer_keys where question_version_id=oldv.id;
  if not found then raise exception 'Previous answer key unavailable';end if;
  prompt:=oldv.prompt;opts:=oldv.options;stim:=oldv.stimulus;exp:=oldv.explanation;med:=oldv.media;rules:=oldv.evaluation_rules;ans:=keyrow.answer_key;keyrules:=keyrow.evaluation_rules;marks:=oldv.default_marks;neg:=oldv.default_negative_marks;
 else
  slot:=p_payload->>'slot';mode:=p_payload->>'mode';path:=p_payload->>'storage_path';oldpath:=p_payload->>'old_path';
  if slot is null or slot not in ('prompt','stimulus','explanation','A','B','C','D') or mode is null or mode not in ('add','replace','remove') then raise exception 'Invalid image location or action';end if;
  if slot='prompt' then container:=prompt;
  elsif slot='stimulus' then container:=stim;
  elsif slot='explanation' then container:=exp;
  else
   if jsonb_typeof(opts) is distinct from 'array' then raise exception 'Options unavailable';end if;
   select ordinality::integer-1 into idx from jsonb_array_elements(opts) with ordinality o(value,ordinality) where value->>'id'=slot;
   if idx is null then raise exception 'Option unavailable';end if;
   container:=opts->idx;
  end if;
  if container is null or container='null'::jsonb then container:='{}'::jsonb;end if;
  if jsonb_typeof(container) is distinct from 'object' then raise exception 'Unsupported image container';end if;
  arr:=coalesce(container->'assets','[]'::jsonb);
  if jsonb_typeof(arr) is distinct from 'array' then raise exception 'Unsupported asset structure';end if;
  if mode in ('replace','remove') then
    if oldpath is null or (select count(*) from jsonb_array_elements(arr) a where a->>'storage_bucket'='Question Image' and a->>'storage_path'=oldpath)<>1 then raise exception 'Existing image not found or ambiguous';end if;
  end if;
  if mode in ('add','replace') then
    if path is null or path not like 'studio/'||q.id::text||'/%' or path !~ '^studio/[0-9a-f-]{36}/[0-9a-f-]{36}\.(png|jpg|webp)$' then raise exception 'Invalid question image path';end if;
    select metadata into object_meta from storage.objects where bucket_id='Question Image' and name=path and archived_at is null and not coalesce(is_delete_marker,false) and (owner_id=actor::text or owner=actor);
    if not found or coalesce(object_meta->>'mimetype','') not in ('image/png','image/jpeg','image/webp') then raise exception 'Uploaded image not found or invalid';end if;
    if coalesce(object_meta->>'size','') !~ '^[0-9]{1,9}$' then raise exception 'Image size unavailable';end if;
    if (object_meta->>'size')::bigint not between 1 and 5242880 then raise exception 'Image must be at most 5 MB';end if;
    width_px:=(p_payload->>'width')::integer;height_px:=(p_payload->>'height')::integer;
    if width_px is null or height_px is null or width_px not between 1 and 8192 or height_px not between 1 and 8192 or width_px::bigint*height_px>25000000 then raise exception 'Invalid image dimensions';end if;
    label:=left(coalesce(nullif(trim(p_payload->>'alt_text'),''),'Question image'),250);
    asset:=jsonb_build_object('type','image','storage_bucket','Question Image','storage_path',path,'alt_text',label,'width',width_px,'height',height_px);
    if exists(select 1 from jsonb_array_elements(arr) a where a->>'storage_path'=path) then raise exception 'Image already attached';end if;
  end if;
  if mode='add' then
    if jsonb_array_length(arr)>=20 then raise exception 'Maximum 20 assets per location';end if;
    nextarr:=arr||jsonb_build_array(asset);
  elsif mode='replace' then
    select jsonb_agg(case when a.value->>'storage_bucket'='Question Image' and a.value->>'storage_path'=oldpath then asset else a.value end order by a.ordinality) into nextarr from jsonb_array_elements(arr) with ordinality a(value,ordinality);
  else
    select coalesce(jsonb_agg(a.value order by a.ordinality),'[]'::jsonb) into nextarr from jsonb_array_elements(arr) with ordinality a(value,ordinality) where not (coalesce(a.value->>'storage_bucket','')='Question Image' and coalesce(a.value->>'storage_path','')=oldpath);
    if slot in ('A','B','C','D') and trim(coalesce(container->>'text',''))='' and jsonb_array_length(nextarr)=0 then raise exception 'An image-only option must retain an image';end if;
  end if;
  container:=jsonb_set(container,'{assets}',nextarr,true);
  if slot='prompt' then prompt:=container;elsif slot='stimulus' then stim:=container;elsif slot='explanation' then exp:=container;else opts:=jsonb_set(opts,array[idx::text],container,false);end if;
 end if;
 insert into public.question_versions(question_id,version_number,question_type,prompt,options,stimulus,media,explanation,default_marks,default_negative_marks,evaluation_rules,created_by)
 values(q.id,v.version_number+1,q.question_type,prompt,opts,stim,med,exp,marks,neg,rules,actor) returning id into new_vid;
 insert into public.question_version_answer_keys(question_version_id,answer_key,evaluation_rules) values(new_vid,ans,keyrules);
 update public.question_answer_keys set current_version_id=new_vid,answer_key=ans,evaluation_rules=keyrules,updated_by=actor,updated_at=now() where question_id=q.id;
 update public.questions set status=case when status='approved' then 'in_review'::public.question_status else status end,updated_by=actor where id=q.id;
 insert into public.admin_audit_logs(admin_id,action,entity_type,entity_id,details) values(actor,case when p_action='restore' then 'studio_version_restored' else 'studio_image_changed' end,'question',q.id,
 jsonb_build_object('previous_version',v.id,'new_version',new_vid,'restored_from',target_id,'image_slot',slot,'image_action',mode,'old_path',oldpath,'new_path',path));
 return jsonb_build_object('version_id',new_vid,'version_number',v.version_number+1,'status',case when q.status='approved' then 'in_review' else q.status::text end);
end $$;
revoke all on function public.admin_question_studio_revision(uuid,uuid,timestamptz,text,jsonb) from public,anon;
grant execute on function public.admin_question_studio_revision(uuid,uuid,timestamptz,text,jsonb) to authenticated;
