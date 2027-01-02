-- The canonical bank question remains unique in a test unless a verified repeat explicitly references its earlier position.
alter table public.test_questions add column repeat_of_position integer;
alter table public.test_questions add constraint test_questions_repeat_position_check check (repeat_of_position is null or (repeat_of_position>0 and repeat_of_position<position));
alter table public.test_questions add constraint test_questions_repeat_target_key unique(test_id,position,question_id,question_version_id);
alter table public.test_questions add constraint test_questions_repeat_target_fkey foreign key(test_id,repeat_of_position,question_id,question_version_id) references public.test_questions(test_id,position,question_id,question_version_id) deferrable initially immediate;
alter table public.test_questions drop constraint test_questions_test_id_question_id_key;
create unique index test_questions_unique_canonical_question on public.test_questions(test_id,question_id) where repeat_of_position is null;
-- Exact same validated asset references are allowed (e.g. one local filename used twice).
-- For different paths use existing private storage fingerprint verification.
create or replace function private.unified_repeat_assets_match(a jsonb,b jsonb) returns boolean language sql stable set search_path='' as $fn$
select coalesce(nullif(a,'null'::jsonb),'[]'::jsonb)=coalesce(nullif(b,'null'::jsonb),'[]'::jsonb) or private.unified_asset_lists_match(a,b);
$fn$;
revoke all on function private.unified_repeat_assets_match(jsonb,jsonb) from public,anon,authenticated;
do $patch$
declare ddl text:=pg_get_functiondef('public.admin_unified_question_upload(jsonb,jsonb,jsonb,boolean)'::regprocedure);old_part text;new_part text;
begin
old_part:=$old$ kind text; report jsonb:=$old$;new_part:=$new$ repeat_plan jsonb; repeat_position integer; canonical_key text; incoming_signature jsonb; incoming_prompt jsonb; incoming_stim jsonb; incoming_exp jsonb; incoming_opt jsonb; repeated_key boolean; kind text; report jsonb:=$new$;
if (length(ddl)-length(replace(ddl,old_part,'')))/length(old_part)<>1 then raise exception 'Unexpected repeated-position source: %',left(old_part,100);end if;
ddl:=replace(ddl,old_part,new_part);
old_part:=$old$i:=i+1;qid:=null;vid:=null;bank_conflict:=null;reviewed_variant:=null;$old$;new_part:=$new$i:=i+1;qid:=null;vid:=null;bank_conflict:=null;reviewed_variant:=null;repeat_plan:=null;repeat_position:=null;canonical_key:=null;$new$;
if (length(ddl)-length(replace(ddl,old_part,'')))/length(old_part)<>1 then raise exception 'Unexpected repeated-position source: %',left(old_part,100);end if;
ddl:=replace(ddl,old_part,new_part);
old_part:=$old$if keytext='' or length(keytext)>240 or keytext=any(seen_keys) then raise exception 'Missing, repeated or invalid question key';end if;seen_keys:=array_append(seen_keys,keytext);$old$;new_part:=$new$if keytext='' or length(keytext)>240 then raise exception 'Missing or invalid question key';end if;repeated_key:=keytext=any(seen_keys);if repeated_key and (not simple or destination not in ('bank','full_length','live')) then raise exception 'Repeated question key';end if;seen_keys:=array_append(seen_keys,keytext);$new$;
if (length(ddl)-length(replace(ddl,old_part,'')))/length(old_part)<>1 then raise exception 'Unexpected repeated-position source: %',left(old_part,100);end if;
ddl:=replace(ddl,old_part,new_part);
old_part:=$old$   if content_key=any(seen_content) then raise exception 'Repeated question content in workbook';end if;seen_content:=array_append(seen_content,content_key);
   select * into q from public.questions where question_key=keytext for share;$old$;new_part:=$new$   incoming_signature:=jsonb_build_object('paper',row_pid,'subject',row_sid,'section',row_section,'unit',unit_id_val,'topic',topic_id_val,'format',fmt,'stem',trim(regexp_replace(stem,'\s+',' ','g')),'stimulus',trim(regexp_replace(coalesce(shared_text,''),'\s+',' ','g')),'options',private.unified_option_texts(opt),'answer',ans,'explanation',trim(regexp_replace(coalesce(row_item->>'explanation',''),'\s+',' ','g')));
   incoming_prompt:=prompt;incoming_stim:=stim;incoming_exp:=exp;incoming_opt:=opt;
   if content_key=any(seen_content) or repeated_key then
    if not simple or destination not in ('bank','full_length','live') then raise exception 'Repeated question content in workbook';end if;
    select pp into repeat_plan from jsonb_array_elements(plans) pp where pp->>'content_key'=content_key and pp->>'repeat_of_row' is null order by (pp->>'row')::integer limit 1;
    if repeat_plan is null then raise exception 'Repeated question key or content has no valid earlier row; review required';end if;
    if gid is not null or repeat_plan->>'group_id' is not null then raise exception 'Repeated grouped question at row %; review passage/DI grouping before upload',repeat_plan->>'row';end if;
    if incoming_signature is distinct from repeat_plan->'incoming_signature'
     or not private.unified_repeat_assets_match(incoming_prompt->'assets',repeat_plan#>'{incoming_prompt,assets}')
     or not private.unified_repeat_assets_match(incoming_stim->'assets',repeat_plan#>'{incoming_stim,assets}')
     or not private.unified_repeat_assets_match(incoming_exp->'assets',repeat_plan#>'{incoming_exp,assets}')
     or exists(select 1 from jsonb_array_elements(incoming_opt) a join jsonb_array_elements(repeat_plan->'incoming_opt') b on a->>'id'=b->>'id' where not private.unified_repeat_assets_match(a->'assets',b->'assets')) then
      raise exception 'Repeated stem at row % has different or unverified content/options/answer/images/context; review before upload',repeat_plan->>'row';
    end if;
    if exists(select 1 from public.questions existing where existing.question_key=keytext and existing.id is distinct from (repeat_plan->>'qid')::uuid) then raise exception 'Repeated row uses a different existing bank key; review before upload';end if;
    if repeated_key and not exists(select 1 from jsonb_array_elements(plans) pp where pp->>'source_key'=keytext and pp->>'key'=repeat_plan->>'key') then raise exception 'Repeated question key identifies a different row; review before upload';end if;
    repeat_position:=(repeat_plan->>'row')::integer;canonical_key:=repeat_plan->>'key';
    qid:=(repeat_plan->>'qid')::uuid;vid:=(repeat_plan->>'vid')::uuid;kind:='reuse';found_group:=null;
    prompt:=repeat_plan->'prompt';stim:=nullif(repeat_plan->'stimulus','null'::jsonb);exp:=nullif(repeat_plan->'explanation','null'::jsonb);opt:=repeat_plan->'options';
   else
   seen_content:=array_append(seen_content,content_key);
   select * into q from public.questions where question_key=keytext for share;$new$;
if (length(ddl)-length(replace(ddl,old_part,'')))/length(old_part)<>1 then raise exception 'Unexpected repeated-position source: %',left(old_part,100);end if;
ddl:=replace(ddl,old_part,new_part);
old_part:=$old$   if exists(select 1 from jsonb_array_elements(opt) o where trim(coalesce(o->>'text',''))='' and coalesce(jsonb_array_length(o->'assets'),0)=0) then raise exception 'All four options require text or an image';end if;$old$;new_part:=$new$   end if;
   if exists(select 1 from jsonb_array_elements(opt) o where trim(coalesce(o->>'text',''))='' and coalesce(jsonb_array_length(o->'assets'),0)=0) then raise exception 'All four options require text or an image';end if;$new$;
if (length(ddl)-length(replace(ddl,old_part,'')))/length(old_part)<>1 then raise exception 'Unexpected repeated-position source: %',left(old_part,100);end if;
ddl:=replace(ddl,old_part,new_part);
old_part:=$old$'key',case when kind='reuse' then q.question_key else keytext end,'qid',qid$old$;new_part:=$new$'key',coalesce(canonical_key,case when kind='reuse' then q.question_key else keytext end),'source_key',keytext,'repeat_of_row',repeat_position,'content_key',content_key,'incoming_signature',incoming_signature,'incoming_prompt',incoming_prompt,'incoming_stim',incoming_stim,'incoming_exp',incoming_exp,'incoming_opt',incoming_opt,'qid',qid$new$;
if (length(ddl)-length(replace(ddl,old_part,'')))/length(old_part)<>1 then raise exception 'Unexpected repeated-position source: %',left(old_part,100);end if;
ddl:=replace(ddl,old_part,new_part);
old_part:=$old$'question_key',case when kind='reuse' then q.question_key else keytext end,'source_question_key',keytext$old$;new_part:=$new$'question_key',coalesce(canonical_key,case when kind='reuse' then q.question_key else keytext end),'repeat_of_row',repeat_position,'source_question_key',keytext$new$;
if (length(ddl)-length(replace(ddl,old_part,'')))/length(old_part)<>1 then raise exception 'Unexpected repeated-position source: %',left(old_part,100);end if;
ddl:=replace(ddl,old_part,new_part);
old_part:=$old$insert into public.test_questions(test_id,question_id,question_version_id,section_title,position,marks,negative_marks,is_compulsory)
   values(test_id,qid,vid,plan->>'section_title',i,(plan->>'marks')::numeric,(plan->>'negative_marks')::numeric,true)$old$;new_part:=$new$insert into public.test_questions(test_id,question_id,question_version_id,section_title,position,marks,negative_marks,is_compulsory,repeat_of_position)
   values(test_id,qid,vid,plan->>'section_title',i,(plan->>'marks')::numeric,(plan->>'negative_marks')::numeric,true,(plan->>'repeat_of_row')::integer)$new$;
if (length(ddl)-length(replace(ddl,old_part,'')))/length(old_part)<>1 then raise exception 'Unexpected repeated-position source: %',left(old_part,100);end if;
ddl:=replace(ddl,old_part,new_part);
old_part:=$old$'new_question_ids',to_jsonb(new_ids),'unified',true$old$;new_part:=$new$'new_question_ids',to_jsonb(new_ids),'repeat_positions',(select coalesce(jsonb_agg(jsonb_build_object('position',pp->'row','repeat_of_position',pp->'repeat_of_row','source_key',pp->'source_key','bank_key',pp->'key')),'[]'::jsonb) from jsonb_array_elements(plans) pp where pp->>'repeat_of_row' is not null),'unified',true$new$;
if (length(ddl)-length(replace(ddl,old_part,'')))/length(old_part)<>1 then raise exception 'Unexpected repeated-position source: %',left(old_part,100);end if;
ddl:=replace(ddl,old_part,new_part);
execute ddl;
end $patch$;
do $patch$
declare ddl text:=pg_get_functiondef('private.start_fixed_assessment(uuid,text,boolean)'::regprocedure);old_part text;new_part text;
begin
old_part:=$old$'single:'||q.id::text$old$;new_part:=$new$'single:'||tq.id::text$new$;
if (length(ddl)-length(replace(ddl,old_part,'')))/length(old_part)<>1 then raise exception 'Unexpected repeated-position source: %',left(old_part,100);end if;
ddl:=replace(ddl,old_part,new_part);
execute ddl;
end $patch$;
do $patch$
declare ddl text:=pg_get_functiondef('public.student_reattempt_test(uuid)'::regprocedure);old_part text;new_part text;
begin
old_part:=$old$ marks, negative_marks, is_compulsory
 )
 select
 v_new_test, question_id, question_version_id, section_title,
 position,
 marks, negative_marks, is_compulsory$old$;new_part:=$new$ marks, negative_marks, is_compulsory, repeat_of_position
 )
 select
 v_new_test, question_id, question_version_id, section_title,
 position,
 marks, negative_marks, is_compulsory, repeat_of_position$new$;
if (length(ddl)-length(replace(ddl,old_part,'')))/length(old_part)<>1 then raise exception 'Unexpected repeated-position source: %',left(old_part,100);end if;
ddl:=replace(ddl,old_part,new_part);
old_part:=$old$and new_tq.question_id = old_tq.question_id$old$;new_part:=$new$and new_tq.position = old_tq.position$new$;
if (length(ddl)-length(replace(ddl,old_part,'')))/length(old_part)<>1 then raise exception 'Unexpected repeated-position source: %',left(old_part,100);end if;
ddl:=replace(ddl,old_part,new_part);
execute ddl;
end $patch$;
do $patch$
declare ddl text:=pg_get_functiondef('public.student_start_completed_live_test(uuid)'::regprocedure);old_part text;new_part text;
begin
old_part:=$old$ marks,negative_marks,is_compulsory
 )
 select v_test_id,question_id,question_version_id,section_title,position,
 marks,negative_marks,is_compulsory$old$;new_part:=$new$ marks,negative_marks,is_compulsory,repeat_of_position
 )
 select v_test_id,question_id,question_version_id,section_title,position,
 marks,negative_marks,is_compulsory,repeat_of_position$new$;
if (length(ddl)-length(replace(ddl,old_part,'')))/length(old_part)<>1 then raise exception 'Unexpected repeated-position source: %',left(old_part,100);end if;
ddl:=replace(ddl,old_part,new_part);
old_part:=$old$and new_tq.question_id=old_tq.question_id$old$;new_part:=$new$and new_tq.position=old_tq.position$new$;
if (length(ddl)-length(replace(ddl,old_part,'')))/length(old_part)<>1 then raise exception 'Unexpected repeated-position source: %',left(old_part,100);end if;
ddl:=replace(ddl,old_part,new_part);
execute ddl;
end $patch$;
do $patch$
declare ddl text:=pg_get_functiondef('public.admin_repost_live_test(uuid,text,timestamp with time zone,timestamp with time zone,boolean)'::regprocedure);old_part text;new_part text;
begin
old_part:=$old$insert into public.test_questions(test_id,question_id,question_version_id,section_title,position,marks,negative_marks,is_compulsory)
  values(tid,item.question_id,vid,item.section_title,item.position,(cfg->>'marks')::numeric,(cfg->>'negative_marks')::numeric,item.is_compulsory)$old$;new_part:=$new$insert into public.test_questions(test_id,question_id,question_version_id,section_title,position,marks,negative_marks,is_compulsory,repeat_of_position)
  values(tid,item.question_id,vid,item.section_title,item.position,(cfg->>'marks')::numeric,(cfg->>'negative_marks')::numeric,item.is_compulsory,item.repeat_of_position)$new$;
if (length(ddl)-length(replace(ddl,old_part,'')))/length(old_part)<>1 then raise exception 'Unexpected repeated-position source: %',left(old_part,100);end if;
ddl:=replace(ddl,old_part,new_part);
execute ddl;
end $patch$;
