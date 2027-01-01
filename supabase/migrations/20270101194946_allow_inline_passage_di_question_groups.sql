-- Allow self-contained passage/DI rows in the universal Questions sheet. Keep shared-content conflicts and group order checks.
do $patch$
declare ddl text:=pg_get_functiondef('public.admin_unified_question_upload(jsonb,jsonb,jsonb,boolean)'::regprocedure);old_part text;new_part text;
begin
old_part:=$old$count(*) filter(where nullif(trim(r.value->>'question_image'),'') is not null) per_row_images from jsonb_array_elements(p_rows)$old$;new_part:=$new$count(*) filter(where nullif(trim(r.value->>'question_image'),'') is not null) per_row_images,count(*) filter(where nullif(trim(r.value->>'question'),'') is not null) question_text_rows from jsonb_array_elements(p_rows)$new$;
if (length(ddl)-length(replace(ddl,old_part,'')))/length(old_part)<>1 then raise exception 'Unexpected group validation source';end if;
ddl:=replace(ddl,old_part,new_part);
old_part:=$old$(group_row.texts+group_row.images=0 and not (simple and group_row.per_row_images=group_row.cnt))$old$;new_part:=$new$(group_row.texts+group_row.images=0 and not (simple and (group_row.question_text_rows=group_row.cnt or group_row.per_row_images=group_row.cnt)))$new$;
if (length(ddl)-length(replace(ddl,old_part,'')))/length(old_part)<>1 then raise exception 'Unexpected group validation source';end if;
ddl:=replace(ddl,old_part,new_part);
old_part:=$old$if fmt in ('passage','data_interpretation','case_study') and shared_text is null and shared_image is null and not (simple and nullif(trim(row_item->>'question_image'),'') is not null) then raise exception 'Shared passage/data text or image required';end if;$old$;new_part:=$new$if fmt in ('passage','data_interpretation','case_study') and shared_text is null and shared_image is null and not simple then raise exception 'Shared passage/data text or image required';end if;$new$;
if (length(ddl)-length(replace(ddl,old_part,'')))/length(old_part)<>1 then raise exception 'Unexpected group validation source';end if;
ddl:=replace(ddl,old_part,new_part);
execute ddl;
end $patch$;
