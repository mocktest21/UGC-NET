-- Compare complete option sets independently of option labels. Case-folding here is
-- deliberately conservative: case-only edits never justify a changed answer.
create or replace function private.unified_option_set(p_options jsonb) returns jsonb language sql immutable set search_path='' as $fn$
select coalesce(jsonb_agg(lower(trim(regexp_replace(coalesce(o->>'text',''),'\s+',' ','g'))) order by lower(trim(regexp_replace(coalesce(o->>'text',''),'\s+',' ','g')))),'[]'::jsonb) from jsonb_array_elements(p_options) o;
$fn$;
create or replace function private.unified_reviewable_option_variant(a jsonb,b jsonb,aa text,ba text) returns boolean language sql immutable set search_path='' as $fn$
select coalesce(
 jsonb_array_length(a)=4 and jsonb_array_length(b)=4
 and (select count(distinct lower(trim(regexp_replace(coalesce(o->>'text',''),'\s+',' ','g')))) from jsonb_array_elements(a) o where trim(coalesce(o->>'text',''))<>'')=4
 and (select count(distinct lower(trim(regexp_replace(coalesce(o->>'text',''),'\s+',' ','g')))) from jsonb_array_elements(b) o where trim(coalesce(o->>'text',''))<>'')=4
 and private.unified_option_texts(a) is distinct from private.unified_option_texts(b)
 and exists(select 1 from jsonb_array_elements(a) o where o->>'id'=aa and trim(coalesce(o->>'text',''))<>'')
 and exists(select 1 from jsonb_array_elements(b) o where o->>'id'=ba and trim(coalesce(o->>'text',''))<>'')
 and (private.unified_option_set(a) is distinct from private.unified_option_set(b)
 or (select trim(regexp_replace(o->>'text','\s+',' ','g')) from jsonb_array_elements(a) o where o->>'id'=aa)=(select trim(regexp_replace(o->>'text','\s+',' ','g')) from jsonb_array_elements(b) o where o->>'id'=ba))
 and not exists(select 1 from jsonb_array_elements(a||b) o where coalesce(jsonb_array_length(o->'assets'),0)>0)
,false)
$fn$;
revoke all on function private.unified_option_set(jsonb),private.unified_reviewable_option_variant(jsonb,jsonb,text,text) from public,anon,authenticated;
do $patch$
declare ddl text:=pg_get_functiondef('public.admin_unified_question_upload(jsonb,jsonb,jsonb,boolean)'::regprocedure);old_part text;new_part text;
begin
old_part:=$old$ bank_conflict jsonb; reviewed_variant jsonb;$old$;new_part:=$new$ bank_conflict jsonb; reviewed_variant jsonb; reviewed_workbook_variant jsonb; earlier_invalid jsonb:='[]'; related_invalid_rows jsonb; workbook_variant_allowed boolean; workbook_token text;$new$;
if (length(ddl)-length(replace(ddl,old_part,'')))/length(old_part)<>1 then raise exception 'Unexpected source: %',left(old_part,100);end if;
ddl:=replace(ddl,old_part,new_part);
old_part:=$old$'expected_kind','expected_version','reviewed_variant_token')$old$;new_part:=$new$'expected_kind','expected_version','reviewed_variant_token','reviewed_variant_note','reviewed_workbook_variant_token','reviewed_workbook_variant_note')$new$;
if (length(ddl)-length(replace(ddl,old_part,'')))/length(old_part)<>1 then raise exception 'Unexpected source: %',left(old_part,100);end if;
ddl:=replace(ddl,old_part,new_part);
old_part:=$old$bank_conflict:=null;reviewed_variant:=null;repeat_plan:=null;$old$;new_part:=$new$bank_conflict:=null;reviewed_variant:=null;reviewed_workbook_variant:=null;related_invalid_rows:='[]';content_key:=null;repeat_plan:=null;$new$;
if (length(ddl)-length(replace(ddl,old_part,'')))/length(old_part)<>1 then raise exception 'Unexpected source: %',left(old_part,100);end if;
ddl:=replace(ddl,old_part,new_part);
old_part:=$old$end if;seen_keys:=array_append(seen_keys,keytext);$old$;new_part:=$new$end if;$new$;
if (length(ddl)-length(replace(ddl,old_part,'')))/length(old_part)<>1 then raise exception 'Unexpected source: %',left(old_part,100);end if;
ddl:=replace(ddl,old_part,new_part);
old_part:=$old$   if content_key=any(seen_content) or repeated_key then
    if not simple or destination not in ('bank','full_length','live') then raise exception 'Repeated question content in workbook';end if;
    select pp into repeat_plan from jsonb_array_elements(plans) pp where pp->>'content_key'=content_key and pp->>'repeat_of_row' is null order by (pp->>'row')::integer limit 1;
    if repeat_plan is null then raise exception 'Repeated question key or content has no valid earlier row; review required';end if;$old$;new_part:=$new$   select coalesce(jsonb_agg((rr->>'row')::integer order by (rr->>'row')::integer),'[]'::jsonb) into related_invalid_rows from jsonb_array_elements(earlier_invalid) rr where rr->>'key'=keytext or rr->>'content_key'=content_key;
   if content_key=any(seen_content) or repeated_key then
    if not simple or destination not in ('bank','full_length','live') then raise exception 'Repeated question content in workbook';end if;
    -- Prefer a verified identical earlier variant, not merely the first matching stem.
    select pp into repeat_plan from jsonb_array_elements(plans) pp where pp->>'content_key'=content_key and pp->>'repeat_of_row' is null
      and pp->'incoming_signature'=incoming_signature and private.unified_repeat_assets_match(incoming_prompt->'assets',pp#>'{incoming_prompt,assets}')
     and private.unified_repeat_assets_match(incoming_stim->'assets',pp#>'{incoming_stim,assets}')
     and private.unified_repeat_assets_match(incoming_exp->'assets',pp#>'{incoming_exp,assets}')
     and not exists(select 1 from jsonb_array_elements(incoming_opt) a join jsonb_array_elements(pp->'incoming_opt') b on a->>'id'=b->>'id' where not private.unified_repeat_assets_match(a->'assets',b->'assets'))
      order by (pp->>'row')::integer limit 1;
    if repeat_plan is null then
     if repeated_key then raise exception 'Repeated question key identifies different content; review before upload';end if;
     select pp into repeat_plan from jsonb_array_elements(plans) pp where pp->>'content_key'=content_key and pp->>'repeat_of_row' is null
       order by (private.unified_option_set(pp->'incoming_opt')=private.unified_option_set(incoming_opt)) desc,(pp->>'row')::integer limit 1;
     if repeat_plan is null then raise exception 'Repeated content has no valid earlier row; review required';end if;
     workbook_variant_allowed:=destination='full_length' and gid is null and repeat_plan->>'group_id' is null and fmt='single_mcq' and repeat_plan#>>'{incoming_signature,format}'='single_mcq'
      and shared_text is null and shared_image is null and coalesce(repeat_plan#>>'{incoming_signature,stimulus}','')=''
      and not exists(select 1 from public.questions eq where eq.question_key=keytext)
      and coalesce(jsonb_array_length(incoming_prompt->'assets'),0)+coalesce(jsonb_array_length(incoming_stim->'assets'),0)+coalesce(jsonb_array_length(incoming_exp->'assets'),0)+coalesce(jsonb_array_length(repeat_plan#>'{incoming_prompt,assets}'),0)+coalesce(jsonb_array_length(repeat_plan#>'{incoming_stim,assets}'),0)+coalesce(jsonb_array_length(repeat_plan#>'{incoming_exp,assets}'),0)=0
      and private.unified_reviewable_option_variant(incoming_opt,repeat_plan->'incoming_opt',ans->>'correct_option_id',repeat_plan#>>'{incoming_signature,answer,correct_option_id}')
      and not exists(select 1 from jsonb_array_elements(plans) pp where pp->>'content_key'=content_key and private.unified_option_set(pp->'incoming_opt')=private.unified_option_set(incoming_opt) and not private.unified_reviewable_option_variant(incoming_opt,pp->'incoming_opt',ans->>'correct_option_id',pp#>>'{incoming_signature,answer,correct_option_id}'));
     workbook_token:=md5(jsonb_build_array('workbook',req,keytext,repeat_plan->>'source_key',repeat_plan->'incoming_signature',incoming_signature)::text);
     bank_conflict:=jsonb_build_object('review_scope','workbook','bank_key',repeat_plan->>'source_key','earlier_row',(repeat_plan->>'row')::integer,'fields',jsonb_build_array('question/options/answer variant'),'bank_question',repeat_plan#>>'{incoming_signature,stem}','bank_options',repeat_plan->'incoming_opt','bank_answer',repeat_plan#>>'{incoming_signature,answer,correct_option_id}','variant_allowed',coalesce(workbook_variant_allowed,false),'review_token',case when workbook_variant_allowed then workbook_token else null end);
     if workbook_variant_allowed and row_item->>'reviewed_workbook_variant_token'=workbook_token and length(trim(coalesce(row_item->>'reviewed_workbook_variant_note',''))) between 8 and 1000 then
      reviewed_workbook_variant:=jsonb_build_object('source_key',repeat_plan->>'source_key','earlier_row',repeat_plan->'row','review_token',workbook_token,'source_review_note',trim(row_item->>'reviewed_workbook_variant_note'));
      repeat_plan:=null;bank_conflict:=null;
     else raise exception 'Repeated stem at row % differs in content/options/answer/images/context; compare both rows before source-reviewed variant creation',repeat_plan->>'row';end if;
    end if;
   end if;
   if repeat_plan is not null then$new$;
if (length(ddl)-length(replace(ddl,old_part,'')))/length(old_part)<>1 then raise exception 'Unexpected source: %',left(old_part,100);end if;
ddl:=replace(ddl,old_part,new_part);
old_part:=$old$   seen_content:=array_append(seen_content,content_key);
   select * into q$old$;new_part:=$new$   select * into q$new$;
if (length(ddl)-length(replace(ddl,old_part,'')))/length(old_part)<>1 then raise exception 'Unexpected source: %',left(old_part,100);end if;
ddl:=replace(ddl,old_part,new_part);
old_part:=$old$    if match_count>1 and simple then
     -- A reviewed variant can share the stem; choose only a unique exact option/answer match.
     select count(*),(array_agg(qq.id))[1] into match_count,match_id from public.questions qq join public.question_answer_keys kk on kk.question_id=qq.id join public.question_versions vv on vv.id=kk.current_version_id
     where qq.subject_id=row_sid and lower(regexp_replace(trim(coalesce(vv.prompt#>>'{stem,text}','')),'\s+',' ','g'))=lower(regexp_replace(stem,'\s+',' ','g')) and lower(regexp_replace(trim(coalesce(vv.stimulus->>'text','')),'\s+',' ','g'))=lower(regexp_replace(coalesce(shared_text,''),'\s+',' ','g')) and private.unified_option_texts(vv.options) is not distinct from private.unified_option_texts(opt) and kk.answer_key->>'correct_option_id'=ans->>'correct_option_id';
     if match_count<>1 then raise exception 'Multiple matching bank questions; no unique exact option and answer match. Review duplicates first';end if;$old$;new_part:=$new$    if match_count>1 and simple then
     -- First choose an exact match, then a unique matching option set. Never let
     -- another generic-stem candidate hide an answer-key conflict.
     select count(*),(array_agg(qq.id))[1] into match_count,match_id from public.questions qq join public.question_answer_keys kk on kk.question_id=qq.id join public.question_versions vv on vv.id=kk.current_version_id
     where qq.subject_id=row_sid and lower(regexp_replace(trim(coalesce(vv.prompt#>>'{stem,text}','')),'\s+',' ','g'))=lower(regexp_replace(stem,'\s+',' ','g')) and lower(regexp_replace(trim(coalesce(vv.stimulus->>'text','')),'\s+',' ','g'))=lower(regexp_replace(coalesce(shared_text,''),'\s+',' ','g')) and regexp_replace(trim(coalesce(vv.prompt#>>'{stem,text}','')),'\s+',' ','g')=regexp_replace(stem,'\s+',' ','g') and private.unified_option_texts(vv.options) is not distinct from private.unified_option_texts(opt) and kk.answer_key->>'correct_option_id'=ans->>'correct_option_id';
     if match_count=0 then
      select count(*),(array_agg(qq.id))[1] into match_count,match_id from public.questions qq join public.question_answer_keys kk on kk.question_id=qq.id join public.question_versions vv on vv.id=kk.current_version_id
       where qq.subject_id=row_sid and lower(regexp_replace(trim(coalesce(vv.prompt#>>'{stem,text}','')),'\s+',' ','g'))=lower(regexp_replace(stem,'\s+',' ','g')) and lower(regexp_replace(trim(coalesce(vv.stimulus->>'text','')),'\s+',' ','g'))=lower(regexp_replace(coalesce(shared_text,''),'\s+',' ','g')) and private.unified_option_set(vv.options)=private.unified_option_set(opt);
      if match_count=0 and destination='full_length' then
       select qq.id into match_id from public.questions qq join public.question_answer_keys kk on kk.question_id=qq.id join public.question_versions vv on vv.id=kk.current_version_id where qq.subject_id=row_sid and lower(regexp_replace(trim(coalesce(vv.prompt#>>'{stem,text}','')),'\s+',' ','g'))=lower(regexp_replace(stem,'\s+',' ','g')) and lower(regexp_replace(trim(coalesce(vv.stimulus->>'text','')),'\s+',' ','g'))=lower(regexp_replace(coalesce(shared_text,''),'\s+',' ','g')) order by (qq.status='approved') desc,qq.question_key limit 1;
       match_count:=case when match_id is null then 0 else 1 end;
      end if;
     end if;
     if match_count<>1 then raise exception 'Multiple matching bank questions; no unique exact content or option-set match. Review duplicates first';end if;$new$;
if (length(ddl)-length(replace(ddl,old_part,'')))/length(old_part)<>1 then raise exception 'Unexpected source: %',left(old_part,100);end if;
ddl:=replace(ddl,old_part,new_part);
old_part:=$old$       and not ('question text'=any(conflict_fields)) and not ('stimulus'=any(conflict_fields)) and 'options'=any(conflict_fields)
       and shared_text is null and shared_image is null and nullif(trim(coalesce(v.stimulus->>'text','')),'') is null
       and incoming_answer_text is not null and incoming_answer_text<>'' and incoming_answer_text=bank_answer_text
       and (select count(distinct trim(regexp_replace(coalesce(o->>'text',''),'\s+',' ','g'))) from jsonb_array_elements(opt) o where trim(coalesce(o->>'text',''))<>'')=4
       and (select count(distinct trim(regexp_replace(coalesce(o->>'text',''),'\s+',' ','g'))) from jsonb_array_elements(v.options) o where trim(coalesce(o->>'text',''))<>'')=4$old$;new_part:=$new$       and not ('stimulus'=any(conflict_fields)) and 'options'=any(conflict_fields)
       and shared_text is null and shared_image is null and nullif(trim(coalesce(v.stimulus->>'text','')),'') is null
       and coalesce(v.prompt->>'studio_format','single_mcq')='single_mcq'
       and private.unified_reviewable_option_variant(opt,v.options,ans->>'correct_option_id',k.answer_key->>'correct_option_id')$new$;
if (length(ddl)-length(replace(ddl,old_part,'')))/length(old_part)<>1 then raise exception 'Unexpected source: %',left(old_part,100);end if;
ddl:=replace(ddl,old_part,new_part);
old_part:=$old$       and (unit_id_val is null or unit_id_val is not distinct from q.unit_id) and (topic_id_val is null or topic_id_val is not distinct from q.topic_id);$old$;new_part:=$new$       ; -- Distinct source questions retain their independently validated Excel unit/topic.$new$;
if (length(ddl)-length(replace(ddl,old_part,'')))/length(old_part)<>1 then raise exception 'Unexpected source: %',left(old_part,100);end if;
ddl:=replace(ddl,old_part,new_part);
old_part:=$old$bank_conflict:=jsonb_build_object('bank_key',q.question_key,$old$;new_part:=$new$bank_conflict:=jsonb_build_object('review_scope','bank','bank_key',q.question_key,$new$;
if (length(ddl)-length(replace(ddl,old_part,'')))/length(old_part)<>1 then raise exception 'Unexpected source: %',left(old_part,100);end if;
ddl:=replace(ddl,old_part,new_part);
old_part:=$old$'bank_answer_text',bank_answer_text,'variant_allowed'$old$;new_part:=$new$'bank_answer_text',bank_answer_text,'same_answer_text',coalesce(incoming_answer_text=bank_answer_text,false),'variant_allowed'$new$;
if (length(ddl)-length(replace(ddl,old_part,'')))/length(old_part)<>1 then raise exception 'Unexpected source: %',left(old_part,100);end if;
ddl:=replace(ddl,old_part,new_part);
old_part:=$old$if variant_allowed and row_item->>'reviewed_variant_token'=variant_token then$old$;new_part:=$new$if variant_allowed and row_item->>'reviewed_variant_token'=variant_token and length(trim(coalesce(row_item->>'reviewed_variant_note',''))) between 8 and 1000 then$new$;
if (length(ddl)-length(replace(ddl,old_part,'')))/length(old_part)<>1 then raise exception 'Unexpected source: %',left(old_part,100);end if;
ddl:=replace(ddl,old_part,new_part);
old_part:=$old$'fields',to_jsonb(conflict_fields),'review_token',variant_token);$old$;new_part:=$new$'fields',to_jsonb(conflict_fields),'review_token',variant_token,'source_review_note',trim(row_item->>'reviewed_variant_note'));$new$;
if (length(ddl)-length(replace(ddl,old_part,'')))/length(old_part)<>1 then raise exception 'Unexpected source: %',left(old_part,100);end if;
ddl:=replace(ddl,old_part,new_part);
old_part:=$old$'reviewed_variant',reviewed_variant,'difficulty',dif$old$;new_part:=$new$'reviewed_variant',reviewed_variant,'reviewed_workbook_variant',reviewed_workbook_variant,'difficulty',dif$new$;
if (length(ddl)-length(replace(ddl,old_part,'')))/length(old_part)<>1 then raise exception 'Unexpected source: %',left(old_part,100);end if;
ddl:=replace(ddl,old_part,new_part);
old_part:=$old$'version_id',vid,'reviewed_variant',reviewed_variant,$old$;new_part:=$new$'version_id',vid,'reviewed_variant',reviewed_variant,'reviewed_workbook_variant',reviewed_workbook_variant,'related_invalid_rows',related_invalid_rows,$new$;
if (length(ddl)-length(replace(ddl,old_part,'')))/length(old_part)<>1 then raise exception 'Unexpected source: %',left(old_part,100);end if;
ddl:=replace(ddl,old_part,new_part);
old_part:=$old$  exception when others then
   if p_apply then raise exception 'Question %: %',row_item->>'question_number',SQLERRM;end if;
   report:=report||jsonb_build_array$old$;new_part:=$new$   seen_keys:=array_append(seen_keys,keytext);seen_content:=array_append(seen_content,content_key);
  exception when others then
   if p_apply then raise exception 'Question %: %',row_item->>'question_number',SQLERRM;end if;
   earlier_invalid:=earlier_invalid||jsonb_build_array(jsonb_build_object('row',i,'key',keytext,'content_key',content_key));
   report:=report||jsonb_build_array$new$;
if (length(ddl)-length(replace(ddl,old_part,'')))/length(old_part)<>1 then raise exception 'Unexpected source: %',left(old_part,100);end if;
ddl:=replace(ddl,old_part,new_part);
old_part:=$old$'message',SQLERRM,'bank_conflict',bank_conflict)$old$;new_part:=$new$'message',SQLERRM,'bank_conflict',bank_conflict,'related_invalid_rows',related_invalid_rows)$new$;
if (length(ddl)-length(replace(ddl,old_part,'')))/length(old_part)<>1 then raise exception 'Unexpected source: %',left(old_part,100);end if;
ddl:=replace(ddl,old_part,new_part);
old_part:=$old$   new_ids:=array_append(new_ids,qid);$old$;new_part:=$new$   if jsonb_typeof(plan->'reviewed_workbook_variant')='object' then
    insert into public.admin_audit_logs(admin_id,action,entity_type,entity_id,details) values(actor,'reviewed_workbook_option_variant','question',qid,(plan->'reviewed_workbook_variant')||jsonb_build_object('new_key',plan->>'key','upload_request_id',req));
   end if;
   new_ids:=array_append(new_ids,qid);$new$;
if (length(ddl)-length(replace(ddl,old_part,'')))/length(old_part)<>1 then raise exception 'Unexpected source: %',left(old_part,100);end if;
ddl:=replace(ddl,old_part,new_part);
execute ddl;
end $patch$;
