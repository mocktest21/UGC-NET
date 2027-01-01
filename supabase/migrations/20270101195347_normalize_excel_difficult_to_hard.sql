-- Normalize Excel difficulty labels for every destination in the universal importer.
do $patch$
declare ddl text:=pg_get_functiondef('public.admin_unified_question_upload(jsonb,jsonb,jsonb,boolean)'::regprocedure);old_part text:=$old$dif:=lower(coalesce(nullif(trim(row_item->>'difficulty'),''),'moderate'));if dif not in ('easy','moderate','hard') then raise exception 'Invalid difficulty';end if;$old$;
begin
if (length(ddl)-length(replace(ddl,old_part,'')))/length(old_part)<>1 then raise exception 'Unexpected difficulty validation source';end if;
execute replace(ddl,old_part,$new$dif:=lower(coalesce(nullif(trim(row_item->>'difficulty'),''),'moderate'));if dif='difficult' then dif:='hard';end if;if dif not in ('easy','moderate','hard') then raise exception 'Invalid difficulty: use Easy, Moderate, Difficult or Hard';end if;$new$);
end $patch$;
