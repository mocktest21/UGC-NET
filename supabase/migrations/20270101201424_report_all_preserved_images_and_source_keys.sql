-- Show every retained image and the incoming key in validation reports; validate resolved options.
do $patch$
declare ddl text:=pg_get_functiondef('public.admin_unified_question_upload(jsonb,jsonb,jsonb,boolean)'::regprocedure);old_part text;new_part text;
begin
old_part:=$old$   if exists(select 1 from jsonb_array_elements(opt) o where trim(coalesce(o->>'text',''))='' and coalesce(jsonb_array_length(o->'assets'),0)=0) then raise exception 'All four options require text or an image';end if;$old$;new_part:=$new$   -- Check resolved options after duplicate resolution so exact-key reuse can retain its existing option images.$new$;
if (length(ddl)-length(replace(ddl,old_part,'')))/length(old_part)<>1 then raise exception 'Unexpected image report source';end if;
ddl:=replace(ddl,old_part,new_part);
old_part:=$old$   if p_apply and (row_item->>'expected_kind' is distinct from kind or (kind='reuse' and row_item->>'expected_version' is distinct from vid::text)) then$old$;new_part:=$new$   if exists(select 1 from jsonb_array_elements(opt) o where trim(coalesce(o->>'text',''))='' and coalesce(jsonb_array_length(o->'assets'),0)=0) then raise exception 'All four options require text or an image';end if;
   if p_apply and (row_item->>'expected_kind' is distinct from kind or (kind='reuse' and row_item->>'expected_version' is distinct from vid::text)) then$new$;
if (length(ddl)-length(replace(ddl,old_part,'')))/length(old_part)<>1 then raise exception 'Unexpected image report source';end if;
ddl:=replace(ddl,old_part,new_part);
old_part:=$old$'question_key',case when kind='reuse' then q.question_key else keytext end,'kind',kind,'version_id',vid,'question_image',coalesce(prompt#>>'{assets,0,alt_text}',stim#>>'{assets,0,alt_text}'),'explanation_image',exp#>>'{assets,0,alt_text}'$old$;new_part:=$new$'question_key',case when kind='reuse' then q.question_key else keytext end,'source_question_key',keytext,'kind',kind,'version_id',vid,
   'question_image',(select string_agg(ra.asset->>'alt_text',', ' order by ra.ord) from jsonb_array_elements(coalesce(nullif(prompt->'assets','null'::jsonb),'[]'::jsonb)||coalesce(nullif(stim->'assets','null'::jsonb),'[]'::jsonb)) with ordinality ra(asset,ord)),
   'explanation_image',(select string_agg(ra.asset->>'alt_text',', ' order by ra.ord) from jsonb_array_elements(coalesce(nullif(exp->'assets','null'::jsonb),'[]'::jsonb)) with ordinality ra(asset,ord)),
   'option_images',(select string_agg((oo.option_item->>'id')||': '||(ra.asset->>'alt_text'),'; ' order by oo.ord,ra.ord) from jsonb_array_elements(opt) with ordinality oo(option_item,ord) cross join lateral jsonb_array_elements(coalesce(nullif(oo.option_item->'assets','null'::jsonb),'[]'::jsonb)) with ordinality ra(asset,ord))$new$;
if (length(ddl)-length(replace(ddl,old_part,'')))/length(old_part)<>1 then raise exception 'Unexpected image report source';end if;
ddl:=replace(ddl,old_part,new_part);
execute ddl;
end $patch$;
