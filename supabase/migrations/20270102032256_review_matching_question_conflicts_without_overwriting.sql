-- Comparison preserves option labels and meaningful text; only normalize whitespace.
create or replace function private.unified_option_texts(p_options jsonb) returns jsonb language sql immutable set search_path='' as $fn$
select jsonb_agg(jsonb_build_object('id',o->>'id','text',trim(regexp_replace(coalesce(o->>'text',''),'\s+',' ','g'))) order by o->>'id') from jsonb_array_elements(p_options) o;
$fn$;
revoke all on function private.unified_option_texts(jsonb) from public,anon,authenticated;
do $patch$
declare ddl text:=pg_get_functiondef('public.admin_unified_question_upload(jsonb,jsonb,jsonb,boolean)'::regprocedure);old_part text;new_part text;
begin
old_part:=$old$ q public.questions%rowtype; v public.question_versions%rowtype;$old$;new_part:=$new$ bank_conflict jsonb; reviewed_variant jsonb; conflict_fields text[]; variant_allowed boolean; variant_token text; incoming_answer_text text; bank_answer_text text; q public.questions%rowtype; v public.question_versions%rowtype;$new$;
if (length(ddl)-length(replace(ddl,old_part,'')))/length(old_part)<>1 then raise exception 'Unexpected conflict review source: %',left(old_part,90);end if;
ddl:=replace(ddl,old_part,new_part);
old_part:=$old$'expected_kind','expected_version') and nullif$old$;new_part:=$new$'expected_kind','expected_version','reviewed_variant_token') and nullif$new$;
if (length(ddl)-length(replace(ddl,old_part,'')))/length(old_part)<>1 then raise exception 'Unexpected conflict review source: %',left(old_part,90);end if;
ddl:=replace(ddl,old_part,new_part);
old_part:=$old$  i:=i+1;qid:=null;vid:=null;keytext:=$old$;new_part:=$new$  i:=i+1;qid:=null;vid:=null;bank_conflict:=null;reviewed_variant:=null;keytext:=$new$;
if (length(ddl)-length(replace(ddl,old_part,'')))/length(old_part)<>1 then raise exception 'Unexpected conflict review source: %',left(old_part,90);end if;
ddl:=replace(ddl,old_part,new_part);
old_part:=$old$    if match_count>1 then raise exception 'Multiple matching bank questions; review duplicates first';end if;$old$;new_part:=$new$    if match_count>1 and simple then
     -- A reviewed variant can share the stem; choose only a unique exact option/answer match.
     select count(*),(array_agg(qq.id))[1] into match_count,match_id from public.questions qq join public.question_answer_keys kk on kk.question_id=qq.id join public.question_versions vv on vv.id=kk.current_version_id
     where qq.subject_id=row_sid and lower(regexp_replace(trim(coalesce(vv.prompt#>>'{stem,text}','')),'\s+',' ','g'))=lower(regexp_replace(stem,'\s+',' ','g')) and lower(regexp_replace(trim(coalesce(vv.stimulus->>'text','')),'\s+',' ','g'))=lower(regexp_replace(coalesce(shared_text,''),'\s+',' ','g')) and private.unified_option_texts(vv.options) is not distinct from private.unified_option_texts(opt) and kk.answer_key->>'correct_option_id'=ans->>'correct_option_id';
     if match_count<>1 then raise exception 'Multiple matching bank questions; no unique exact option and answer match. Review duplicates first';end if;
    elsif match_count>1 then raise exception 'Multiple matching bank questions; review duplicates first';end if;$new$;
if (length(ddl)-length(replace(ddl,old_part,'')))/length(old_part)<>1 then raise exception 'Unexpected conflict review source: %',left(old_part,90);end if;
ddl:=replace(ddl,old_part,new_part);
old_part:=$old$    if regexp_replace(trim(coalesce(v.prompt#>>'{stem,text}','')),'\s+',' ','g')<>regexp_replace(stem,'\s+',' ','g') or regexp_replace(trim(coalesce(v.stimulus->>'text','')),'\s+',' ','g')<>regexp_replace(coalesce(shared_text,''),'\s+',' ','g') or k.answer_key->>'correct_option_id' is distinct from ans->>'correct_option_id' or (select jsonb_agg(jsonb_build_object('id',o->>'id','text',trim(coalesce(o->>'text',''))) order by o->>'id') from jsonb_array_elements(v.options) o) is distinct from (select jsonb_agg(jsonb_build_object('id',o->>'id','text',trim(coalesce(o->>'text',''))) order by o->>'id') from jsonb_array_elements(opt) o) then raise exception 'Matching bank question has different content/options/answer; correct it in Question Bank';end if;$old$;new_part:=$new$    conflict_fields:=array_remove(array[
     case when regexp_replace(trim(coalesce(v.prompt#>>'{stem,text}','')),'\s+',' ','g')<>regexp_replace(stem,'\s+',' ','g') then 'question text' end,
     case when regexp_replace(trim(coalesce(v.stimulus->>'text','')),'\s+',' ','g')<>regexp_replace(coalesce(shared_text,''),'\s+',' ','g') then 'stimulus' end,
     case when private.unified_option_texts(v.options) is distinct from private.unified_option_texts(opt) then 'options' end,
     case when k.answer_key->>'correct_option_id' is distinct from ans->>'correct_option_id' then 'answer key' end],null);
    if cardinality(conflict_fields)>0 then
     select trim(regexp_replace(coalesce(o->>'text',''),'\s+',' ','g')) into incoming_answer_text from jsonb_array_elements(opt) o where o->>'id'=ans->>'correct_option_id';
     select trim(regexp_replace(coalesce(o->>'text',''),'\s+',' ','g')) into bank_answer_text from jsonb_array_elements(v.options) o where o->>'id'=k.answer_key->>'correct_option_id';
     variant_allowed:=simple and destination='full_length' and q.status='approved' and q.question_key is distinct from keytext and gid is null and q.stimulus_group_id is null and fmt='single_mcq'
       and not ('question text'=any(conflict_fields)) and not ('stimulus'=any(conflict_fields)) and 'options'=any(conflict_fields)
       and shared_text is null and shared_image is null and nullif(trim(coalesce(v.stimulus->>'text','')),'') is null
       and incoming_answer_text is not null and incoming_answer_text<>'' and incoming_answer_text=bank_answer_text
       and (select count(distinct trim(regexp_replace(coalesce(o->>'text',''),'\s+',' ','g'))) from jsonb_array_elements(opt) o where trim(coalesce(o->>'text',''))<>'')=4
       and (select count(distinct trim(regexp_replace(coalesce(o->>'text',''),'\s+',' ','g'))) from jsonb_array_elements(v.options) o where trim(coalesce(o->>'text',''))<>'')=4
       and coalesce(jsonb_array_length(prompt->'assets'),0)+coalesce(jsonb_array_length(stim->'assets'),0)+coalesce(jsonb_array_length(exp->'assets'),0)+coalesce(jsonb_array_length(v.prompt->'assets'),0)+coalesce(jsonb_array_length(v.stimulus->'assets'),0)+coalesce(jsonb_array_length(v.explanation->'assets'),0)=0
       and not exists(select 1 from jsonb_array_elements(opt||v.options) o where coalesce(jsonb_array_length(o->'assets'),0)>0)
       and (unit_id_val is null or unit_id_val is not distinct from q.unit_id) and (topic_id_val is null or topic_id_val is not distinct from q.topic_id);
     variant_token:=md5(jsonb_build_array(keytext,q.id,v.id,stem,shared_text,opt,ans,exp,unit_id_val,topic_id_val,fmt)::text);
     bank_conflict:=jsonb_build_object('bank_key',q.question_key,'bank_id',q.id,'bank_version',v.id,'fields',to_jsonb(conflict_fields),'bank_question',v.prompt#>>'{stem,text}','bank_options',v.options,'bank_answer',k.answer_key->>'correct_option_id','incoming_answer_text',incoming_answer_text,'bank_answer_text',bank_answer_text,'variant_allowed',coalesce(variant_allowed,false),'review_token',case when variant_allowed then variant_token else null end);
     if variant_allowed and row_item->>'reviewed_variant_token'=variant_token then
      reviewed_variant:=jsonb_build_object('bank_key',q.question_key,'bank_id',q.id,'bank_version',v.id,'fields',to_jsonb(conflict_fields),'review_token',variant_token);
      kind:='new';qid:=null;vid:=null;found_group:=null;
     else
      raise exception 'Matching bank question % differs in %; compare original source before correction or reviewed variant creation',q.question_key,array_to_string(conflict_fields,', ');
     end if;
    else$new$;
if (length(ddl)-length(replace(ddl,old_part,'')))/length(old_part)<>1 then raise exception 'Unexpected conflict review source: %',left(old_part,90);end if;
ddl:=replace(ddl,old_part,new_part);
old_part:=$old$    kind:='reuse';vid:=v.id;found_group:=q.stimulus_group_id;
   else$old$;new_part:=$new$    kind:='reuse';vid:=v.id;found_group:=q.stimulus_group_id;
    end if;
   else$new$;
if (length(ddl)-length(replace(ddl,old_part,'')))/length(old_part)<>1 then raise exception 'Unexpected conflict review source: %',left(old_part,90);end if;
ddl:=replace(ddl,old_part,new_part);
old_part:=$old$'existing_group',found_group,'difficulty',dif$old$;new_part:=$new$'existing_group',found_group,'reviewed_variant',reviewed_variant,'difficulty',dif$new$;
if (length(ddl)-length(replace(ddl,old_part,'')))/length(old_part)<>1 then raise exception 'Unexpected conflict review source: %',left(old_part,90);end if;
ddl:=replace(ddl,old_part,new_part);
old_part:=$old$'source_question_key',keytext,'kind',kind,'version_id',vid,$old$;new_part:=$new$'source_question_key',keytext,'kind',kind,'version_id',vid,'reviewed_variant',reviewed_variant,$new$;
if (length(ddl)-length(replace(ddl,old_part,'')))/length(old_part)<>1 then raise exception 'Unexpected conflict review source: %',left(old_part,90);end if;
ddl:=replace(ddl,old_part,new_part);
old_part:=$old$'question_key',keytext,'kind','invalid','message',SQLERRM)$old$;new_part:=$new$'question_key',keytext,'kind','invalid','message',SQLERRM,'bank_conflict',bank_conflict)$new$;
if (length(ddl)-length(replace(ddl,old_part,'')))/length(old_part)<>1 then raise exception 'Unexpected conflict review source: %',left(old_part,90);end if;
ddl:=replace(ddl,old_part,new_part);
old_part:=$old$   new_ids:=array_append(new_ids,qid);$old$;new_part:=$new$   if jsonb_typeof(plan->'reviewed_variant')='object' then
    insert into public.admin_audit_logs(admin_id,action,entity_type,entity_id,details) values(actor,'reviewed_question_option_variant','question',qid,(plan->'reviewed_variant')||jsonb_build_object('new_key',plan->>'key','upload_request_id',req));
   end if;
   new_ids:=array_append(new_ids,qid);$new$;
if (length(ddl)-length(replace(ddl,old_part,'')))/length(old_part)<>1 then raise exception 'Unexpected conflict review source: %',left(old_part,90);end if;
ddl:=replace(ddl,old_part,new_part);
execute ddl;
end $patch$;
