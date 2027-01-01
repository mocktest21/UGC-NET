-- Preserve ordered pre-staged image collections and verify duplicate assets before reuse.
create or replace function private.unified_asset_lists_match(p_left jsonb,p_right jsonb) returns boolean language sql stable set search_path='' as $fn$
select coalesce(
 jsonb_array_length(coalesce(nullif(p_left,'null'::jsonb),'[]'::jsonb))=jsonb_array_length(coalesce(nullif(p_right,'null'::jsonb),'[]'::jsonb))
 and not exists(
 select 1
 from jsonb_array_elements(coalesce(nullif(p_left,'null'::jsonb),'[]'::jsonb)) with ordinality l(ref,ord)
 join jsonb_array_elements(coalesce(nullif(p_right,'null'::jsonb),'[]'::jsonb)) with ordinality r(ref,ord) using(ord)
 left join storage.objects lo on lo.bucket_id='Question Image' and lo.name=l.ref->>'storage_path' and lo.archived_at is null and not coalesce(lo.is_delete_marker,false)
 left join storage.objects ro on ro.bucket_id='Question Image' and ro.name=r.ref->>'storage_path' and ro.archived_at is null and not coalesce(ro.is_delete_marker,false)
 where not coalesce(
 l.ref->>'storage_bucket'='Question Image' and r.ref->>'storage_bucket'='Question Image' and lo.id is not null and ro.id is not null
 and lo.metadata->>'mimetype'=ro.metadata->>'mimetype' and lo.metadata->>'mimetype' in ('image/png','image/jpeg','image/webp')
 and lo.metadata->>'size'=ro.metadata->>'size' and coalesce(lo.metadata->>'size','') ~ '^[0-9]{1,9}$'
 and (lo.name=ro.name or (nullif(lo.metadata->>'eTag','') is not null and lo.metadata->>'eTag'=ro.metadata->>'eTag'))
 and l.ref->>'width' is not distinct from r.ref->>'width' and l.ref->>'height' is not distinct from r.ref->>'height'
 ,false)),false);
$fn$;
revoke all on function private.unified_asset_lists_match(jsonb,jsonb) from public,anon,authenticated;
do $patch$
declare ddl text:=pg_get_functiondef('public.admin_unified_question_upload(jsonb,jsonb,jsonb,boolean)'::regprocedure);old_part text;new_part text;
begin
old_part:=$old$    if exists(select 1 from public.question_image_assets where question_key=keytext group by case when role in ('question','stimulus') then 'visual' else role end having count(*)>1)
    or exists(select 1 from public.question_image_assets where question_key=keytext and role not in ('question','stimulus','explanation')) then
      raise exception 'Key % has multiple or option images in existing storage. Review using legacy uploader; no image will be discarded',keytext;
    end if;$old$;new_part:=$new$    if exists(select 1 from public.question_image_assets where question_key=keytext and (role not in ('question','stimulus','explanation','option_a','option_b','option_c','option_d') or (role like 'option_%' and upper(option_id) is distinct from upper(right(role,1))))) then
      raise exception 'Key % has an unsupported or conflicting image role; review mapping before upload',keytext;
    end if;
    if exists(select 1 from public.question_image_assets where question_key=keytext and role='question') and exists(select 1 from public.question_image_assets where question_key=keytext and role='stimulus') then
      raise exception 'Key % has both question and shared stimulus images; review mapping before upload',keytext;
    end if;$new$;
if (length(ddl)-length(replace(ddl,old_part,'')))/length(old_part)<>1 then raise exception 'Unexpected image validation source';end if;
ddl:=replace(ddl,old_part,new_part);
old_part:=$old$for ma in select qa.*,o.id object_id from public.question_image_assets qa left join storage.objects o on o.bucket_id=qa.storage_bucket and o.name=qa.storage_path and o.archived_at is null and not coalesce(o.is_delete_marker,false) where qa.question_key=keytext order by qa.role loop$old$;new_part:=$new$for ma in select qa.*,o.id object_id,o.metadata object_metadata,count(*) over(partition by qa.role) role_count,row_number() over(partition by qa.role order by qa.filename,qa.storage_path,qa.id) role_position from public.question_image_assets qa left join storage.objects o on o.bucket_id=qa.storage_bucket and o.name=qa.storage_path and o.archived_at is null and not coalesce(o.is_delete_marker,false) where qa.question_key=keytext order by qa.role,qa.filename,qa.storage_path,qa.id loop$new$;
if (length(ddl)-length(replace(ddl,old_part,'')))/length(old_part)<>1 then raise exception 'Unexpected image validation source';end if;
ddl:=replace(ddl,old_part,new_part);
old_part:=$old$     mapped_field:=case ma.role when 'explanation' then 'explanation_image' else 'question_image' end;
     if nullif(trim(row_item->>mapped_field),'') is not null and trim(row_item->>mapped_field)<>ma.filename then raise exception 'Key % already has a different stored % image',keytext,ma.role;end if;
     token:='@stored:'||md5(ma.storage_path);
     p_files:=jsonb_set(p_files,array[token],jsonb_build_object('path',ma.storage_path,'width',ma.width,'height',ma.height,'mapping_id',ma.id,'filename',ma.filename),true);
     row_item:=jsonb_set(row_item,array[case when ma.role='stimulus' and nullif(trim(row_item->>'group_id'),'') is not null then 'stimulus_image' else mapped_field end],to_jsonb(token),true);
     if ma.role='stimulus' and nullif(trim(row_item->>'group_id'),'') is not null then row_item:=row_item-'question_image';end if;$old$;new_part:=$new$     if coalesce(ma.object_metadata->>'mimetype','')<>ma.content_type or coalesce(ma.object_metadata->>'size','') !~ '^[0-9]{1,9}$' then raise exception 'Stored image metadata invalid for key %',keytext;end if;
     if (ma.object_metadata->>'size')::bigint not between 1 and 5242880 then raise exception 'Stored image exceeds size limit for key %',keytext;end if;
     mapped_field:=case when ma.role='explanation' then 'explanation_image' when ma.role like 'option_%' then ma.role||'_image' when ma.role='stimulus' and nullif(trim(row_item->>'group_id'),'') is not null then 'stimulus_image' else 'question_image' end;
     if ma.role_position=1 then
      if nullif(trim(row_item->>(case when mapped_field='stimulus_image' then 'question_image' else mapped_field end)),'') is not null and trim(row_item->>(case when mapped_field='stimulus_image' then 'question_image' else mapped_field end))<>ma.filename then raise exception 'Key % already has a different stored % image',keytext,ma.role;end if;
      token:='@stored:'||md5(case when ma.role_count>1 then keytext||'|'||mapped_field||'|'||ma.storage_path else ma.storage_path end);
      p_files:=jsonb_set(p_files,array[token],jsonb_build_object('path',ma.storage_path,'width',ma.width,'height',ma.height,'mapping_id',ma.id,'filename',ma.filename,'extra_assets','[]'::jsonb),true);
      row_item:=jsonb_set(row_item,array[mapped_field],to_jsonb(token),true);
      if mapped_field='stimulus_image' then row_item:=row_item-'question_image';end if;
     else
      token:=row_item->>mapped_field;
      p_files:=jsonb_set(p_files,array[token,'extra_assets'],coalesce(p_files#>array[token,'extra_assets'],'[]'::jsonb)||jsonb_build_array(jsonb_build_object('type','image','storage_bucket','Question Image','storage_path',ma.storage_path,'alt_text',ma.filename,'width',ma.width,'height',ma.height)),true);
     end if;$new$;
if (length(ddl)-length(replace(ddl,old_part,'')))/length(old_part)<>1 then raise exception 'Unexpected image validation source';end if;
ddl:=replace(ddl,old_part,new_part);
old_part:=$old$    if f='question_image' then prompt:=jsonb_set(prompt,'{assets}',jsonb_build_array(ref));
    elsif f='stimulus_image' then stim:=jsonb_set(stim,'{assets}',jsonb_build_array(ref));
    elsif f='explanation_image' then exp:=jsonb_set(exp,'{assets}',jsonb_build_array(ref));
    else idx:=ascii(upper(substr(f,8,1)))-65;opt:=jsonb_set(opt,array[idx::text,'assets'],jsonb_build_array(ref),true);end if;$old$;new_part:=$new$    if f='question_image' then prompt:=jsonb_set(prompt,'{assets}',jsonb_build_array(ref)||case when simple and descriptor ? 'mapping_id' then coalesce(descriptor->'extra_assets','[]'::jsonb) else '[]'::jsonb end);
    elsif f='stimulus_image' then stim:=jsonb_set(stim,'{assets}',jsonb_build_array(ref)||case when simple and descriptor ? 'mapping_id' then coalesce(descriptor->'extra_assets','[]'::jsonb) else '[]'::jsonb end);
    elsif f='explanation_image' then exp:=jsonb_set(exp,'{assets}',jsonb_build_array(ref)||case when simple and descriptor ? 'mapping_id' then coalesce(descriptor->'extra_assets','[]'::jsonb) else '[]'::jsonb end);
    else idx:=ascii(upper(substr(f,8,1)))-65;opt:=jsonb_set(opt,array[idx::text,'assets'],jsonb_build_array(ref)||case when simple and descriptor ? 'mapping_id' then coalesce(descriptor->'extra_assets','[]'::jsonb) else '[]'::jsonb end,true);end if;$new$;
if (length(ddl)-length(replace(ddl,old_part,'')))/length(old_part)<>1 then raise exception 'Unexpected image validation source';end if;
ddl:=replace(ddl,old_part,new_part);
old_part:=$old$raise exception 'Matching bank question must be approved before reuse in another test'$old$;new_part:=$new$raise exception 'Matching bank question % must be approved before reuse in another test (status: %)',q.question_key,q.status$new$;
if (length(ddl)-length(replace(ddl,old_part,'')))/length(old_part)<>1 then raise exception 'Unexpected image validation source';end if;
ddl:=replace(ddl,old_part,new_part);
old_part:=$old$    if jsonb_array_length(prompt->'assets')>0 or coalesce(jsonb_array_length(stim->'assets'),0)>0 or coalesce(jsonb_array_length(exp->'assets'),0)>0 or exists(select 1 from jsonb_array_elements(opt) o where coalesce(jsonb_array_length(o->'assets'),0)>0) or coalesce(jsonb_array_length(v.prompt->'assets'),0)>0 or coalesce(jsonb_array_length(v.stimulus->'assets'),0)>0 or exists(select 1 from jsonb_array_elements(v.options) o where coalesce(jsonb_array_length(o->'assets'),0)>0) then raise exception 'Image-bearing duplicate requires manual review; existing images are not replaced';end if;$old$;new_part:=$new$    if destination='live' or not simple then
     if jsonb_array_length(prompt->'assets')>0 or coalesce(jsonb_array_length(stim->'assets'),0)>0 or coalesce(jsonb_array_length(exp->'assets'),0)>0 or exists(select 1 from jsonb_array_elements(opt) o where coalesce(jsonb_array_length(o->'assets'),0)>0) or coalesce(jsonb_array_length(v.prompt->'assets'),0)>0 or coalesce(jsonb_array_length(v.stimulus->'assets'),0)>0 or coalesce(jsonb_array_length(v.explanation->'assets'),0)>0 or exists(select 1 from jsonb_array_elements(v.options) o where coalesce(jsonb_array_length(o->'assets'),0)>0) then raise exception 'Image-bearing duplicate requires manual review for confidential live or legacy uploads; existing images are not replaced';end if;
    else
     if not private.unified_asset_lists_match(case when q.question_key=keytext and coalesce(jsonb_array_length(prompt->'assets'),0)=0 then v.prompt->'assets' else prompt->'assets' end,v.prompt->'assets')
     or not private.unified_asset_lists_match(case when q.question_key=keytext and coalesce(jsonb_array_length(stim->'assets'),0)=0 then v.stimulus->'assets' else stim->'assets' end,v.stimulus->'assets')
     or not private.unified_asset_lists_match(case when q.question_key=keytext and coalesce(jsonb_array_length(exp->'assets'),0)=0 then v.explanation->'assets' else exp->'assets' end,v.explanation->'assets')
     or exists(select 1 from jsonb_array_elements(opt) incoming join jsonb_array_elements(v.options) existing on incoming->>'id'=existing->>'id' where not private.unified_asset_lists_match(case when q.question_key=keytext and coalesce(jsonb_array_length(incoming->'assets'),0)=0 then existing->'assets' else incoming->'assets' end,existing->'assets')) then
      raise exception 'Image-bearing duplicate differs from bank key % or an image cannot be verified; review required, no image replaced',q.question_key;
     end if;
     prompt:=v.prompt;stim:=v.stimulus;exp:=v.explanation;opt:=v.options;
    end if;$new$;
if (length(ddl)-length(replace(ddl,old_part,'')))/length(old_part)<>1 then raise exception 'Unexpected image validation source';end if;
ddl:=replace(ddl,old_part,new_part);
execute ddl;
end $patch$;
