-- Derive standalone UGC NET mocks from immutable stage rules; keep legacy combined imports unchanged.
do $patch$
declare ddl text:=pg_get_functiondef('public.admin_unified_question_upload(jsonb,jsonb,jsonb,boolean)'::regprocedure); old_part text; new_part text;
begin
 old_part:=$old$ if n<>fp.total_questions then raise exception 'This stage requires exactly % questions, found %',fp.total_questions,n;end if;$old$;
 new_part:=$new$ if coalesce(nullif(p_config->>'pattern_scope',''),'combined') not in ('combined','paper_1','paper_2') then raise exception 'Invalid mock paper scope';end if;
  if coalesce(nullif(p_config->>'pattern_scope',''),'combined')<>'combined' then
   if exam_code<>'UGC_NET' or coalesce(selected_rule.rule_config->>'timing_mode','combined')<>'combined' or coalesce(selected_rule.rule_config->'qualification','[]'::jsonb)<>'[]'::jsonb then raise exception 'Standalone papers require the UGC NET combined-clock pattern without cross-paper qualification';end if;
   select coalesce(jsonb_agg(b.value order by b.ord),'[]'::jsonb) into fp.blocks from jsonb_array_elements(fp.blocks) with ordinality b(value,ord) join public.papers pa on pa.id=(b.value->>'paper_id')::uuid where pa.code=upper(p_config->>'pattern_scope') and pa.stage_id=fp.stage_id and pa.exam_id=eid and pa.is_active;
   if jsonb_array_length(fp.blocks)<>1 then raise exception 'Configure one matching saved paper block before uploading';end if;
   fp.total_questions:=(fp.blocks->0->>'question_count')::integer;
   if fp.total_questions<>(case when p_config->>'pattern_scope'='paper_1' then 50 else 100 end) then raise exception 'Saved paper block does not match the UGC NET standalone count';end if;
   fp.total_marks:=fp.total_questions*(fp.blocks->0->>'marks')::numeric;
   fp.duration_minutes:=coalesce(nullif(p_config->>'duration_minutes','')::integer,case when p_config->>'pattern_scope'='paper_1' then 60 else 120 end);
   if fp.duration_minutes not between 1 and 360 then raise exception 'Standalone duration must be 1–360 minutes';end if;
   if p_config->>'pattern_scope'='paper_1' then
    if nullif(fp.blocks->0->>'subject_id','') is null then raise exception 'Configure the common Paper 1 subject first';end if;
    fp.audience_paper_id:=null;
   else
    fp.audience_paper_id:=(fp.blocks->0->>'paper_id')::uuid;
   end if;
  end if;
  if n<>fp.total_questions then raise exception 'Selected mock requires exactly % questions, found %',fp.total_questions,n;end if;$new$;
 if strpos(ddl,old_part)=0 or (length(ddl)-length(replace(ddl,old_part,'')))/length(old_part)<>1 then raise exception 'Unexpected source for public.admin_unified_question_upload(jsonb,jsonb,jsonb,boolean)';end if;
 ddl:=replace(ddl,old_part,new_part);
 old_part:=$old$'audience_subject_id',sid,'shuffle_groups'$old$;
 new_part:=$new$'audience_subject_id',sid,'scope',coalesce(nullif(p_config->>'pattern_scope',''),'combined'),'shuffle_groups'$new$;
 if strpos(ddl,old_part)=0 or (length(ddl)-length(replace(ddl,old_part,'')))/length(old_part)<>1 then raise exception 'Unexpected source for public.admin_unified_question_upload(jsonb,jsonb,jsonb,boolean)';end if;
 ddl:=replace(ddl,old_part,new_part);
 old_part:=$old$     if destination='live' then raise exception 'Key % has previously stored images. Do not reuse pre-staged legacy images in a confidential live test',keytext;end if;$old$;
 new_part:=$new$     if destination='live' and (
      not exists(select 1 from storage.buckets b where b.id=ma.storage_bucket and not b.public)
      or exists(select 1 from public.question_image_assets a where a.storage_bucket=ma.storage_bucket and a.storage_path=ma.storage_path and a.question_key<>keytext)
      or exists(select 1 from public.question_versions v where strpos(v.prompt::text,to_jsonb(ma.storage_path)::text)>0 or strpos(v.stimulus::text,to_jsonb(ma.storage_path)::text)>0 or strpos(v.options::text,to_jsonb(ma.storage_path)::text)>0 or strpos(v.explanation::text,to_jsonb(ma.storage_path)::text)>0)
     ) then raise exception 'Stored image for key % is not an unused private pre-staged asset; review confidentiality before reuse',keytext;end if;$new$;
 if strpos(ddl,old_part)=0 or (length(ddl)-length(replace(ddl,old_part,'')))/length(old_part)<>1 then raise exception 'Unexpected source for public.admin_unified_question_upload(jsonb,jsonb,jsonb,boolean)';end if;
 ddl:=replace(ddl,old_part,new_part);
 execute ddl;
end $patch$;
do $patch$
declare ddl text:=pg_get_functiondef('public.student_list_rule_full_length_tests()'::regprocedure); old_part text; new_part text;
begin
 old_part:=$old$'subject_name',su.name,'stage_name'$old$;
 new_part:=$new$'subject_name',su.name,'paper_scope_id',case when t.full_length_pattern->>'scope' in ('paper_1','paper_2') then t.full_length_pattern#>>'{blocks,0,paper_id}' else null end,'stage_name'$new$;
 if strpos(ddl,old_part)=0 or (length(ddl)-length(replace(ddl,old_part,'')))/length(old_part)<>1 then raise exception 'Unexpected source for public.student_list_rule_full_length_tests()';end if;
 ddl:=replace(ddl,old_part,new_part);
 execute ddl;
end $patch$;
