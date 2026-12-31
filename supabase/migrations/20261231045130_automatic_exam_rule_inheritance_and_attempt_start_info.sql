CREATE OR REPLACE FUNCTION public.admin_unified_question_upload(p_config jsonb, p_rows jsonb, p_files jsonb DEFAULT '{}'::jsonb, p_apply boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
 actor uuid:=auth.uid(); req uuid; destination text; eid uuid; pid uuid; sid uuid; p1 uuid; s1 uuid; row_pid uuid; row_sid uuid; exam_code text; stage_id uuid;
 n integer; i integer:=0; row_item jsonb; group_row record; gid text; gorder integer; qnum integer; previous_num integer:=0; first_pos integer; last_pos integer;
 shared_text text; shared_image text; fmt text; stem text; keytext text; unit_id_val uuid; topic_id_val uuid; dif text; marks numeric; neg numeric; yr integer; session_name text; shift_name text; src text; duration integer;
 opt jsonb; prompt jsonb; stim jsonb; exp jsonb; ans jsonb; f text; file_name text; descriptor jsonb; ref jsonb; path text; meta jsonb; idx integer; width_px integer; height_px integer;
 q public.questions%rowtype; v public.question_versions%rowtype; k public.question_answer_keys%rowtype; match_count integer; match_id uuid; qid uuid; vid uuid;
 kind text; report jsonb:='[]'; plans jsonb:='[]'; plan jsonb; seen_keys text[]:='{}'; seen_ids uuid[]:='{}'; seen_content text[]:='{}'; content_key text;
 new_ids uuid[]:='{}'; test_id uuid; tqid uuid; result jsonb; total numeric:=0; prior jsonb; sig text; group_prefix text; found_group text; group_count integer;
 simple boolean:=coalesce(p_config->>'key_mapping_v2','false')='true'; normalized_rows jsonb:='[]'; ma record; mapped_field text; token text; local_required jsonb:='[]'; img record; imgname text; imgtype text; group_visuals integer;
 dynamic_full boolean:=p_config->>'destination'='full_length' and nullif(p_config->>'pattern_stage_id','') is not null; fp public.exam_full_length_patterns%rowtype; stage_name text; blocks jsonb:='[]'; blk jsonb; row_block jsonb; resolved_sid uuid; resolved_pid uuid; upto integer:=0; snap jsonb; row_section text; expected_revision uuid; selected_rule public.exam_rule_versions%rowtype; selected_rule_id uuid; defaults_rule_id uuid; defaults_rule public.exam_rule_versions%rowtype; mode_defaults jsonb:='{}'; defaults_attempts integer; defaults_solutions boolean:=true;
begin
 perform question_report_private.require_admin();
 if p_apply is null or jsonb_typeof(p_config) is distinct from 'object' or jsonb_typeof(p_rows) is distinct from 'array' or jsonb_typeof(p_files) is distinct from 'object' then raise exception 'Invalid upload';end if;
 n:=jsonb_array_length(p_rows);if n not between 1 and 300 or pg_column_size(p_rows)>6000000 or pg_column_size(p_files)>500000 then raise exception 'Use 1–300 questions per upload; split larger banks';end if;
 req:=(p_config->>'request_id')::uuid;destination:=p_config->>'destination';eid:=(p_config->>'exam_id')::uuid;pid:=nullif(p_config->>'paper_id','')::uuid;sid:=nullif(p_config->>'subject_id','')::uuid;
 if req is null or destination is null or destination not in ('bank','live','pyq','full_length') then raise exception 'Select upload destination';end if;
 sig:=md5(p_config::text||p_rows::text||p_files::text);
 if p_apply then
  perform pg_advisory_xact_lock(hashtextextended(req::text,0));
  select details into prior from public.admin_audit_logs where admin_id=actor and entity_id=req and action='unified_question_upload' order by id desc limit 1;
  if found then if prior->>'signature'<>sig then raise exception 'This upload was already saved with different content';end if;return prior->'result';end if;
  perform pg_advisory_xact_lock(hashtextextended(eid::text,0));
 end if;
 if nullif(p_config->>'exam_rule_version_id','') is not null and not dynamic_full then raise exception 'Rule versions currently attach only to universal full-length drafts';end if;
 if dynamic_full then
  if not simple then raise exception 'Use the universal Questions template for dynamic full length';end if;
  stage_id:=(p_config->>'pattern_stage_id')::uuid;expected_revision:=nullif(p_config->>'pattern_revision','')::uuid;
  select e.code,st.name into exam_code,stage_name from public.exam_stages st join public.exams e on e.id=st.exam_id where st.id=stage_id and e.id=eid;
  if not found then raise exception 'Select a valid examination stage';end if;
  select f.* into fp from public.exam_full_length_patterns f where f.stage_id=(p_config->>'pattern_stage_id')::uuid and f.enabled for share;
  if not found or fp.revision is distinct from expected_revision then raise exception 'Full-length pattern unavailable or changed. Reload the pattern and validate again';end if;
  select r.id into selected_rule_id from public.exam_rule_versions r where r.stage_id=fp.stage_id and r.pattern_revision=fp.revision order by version_number desc limit 1;
  if selected_rule_id is null then raise exception 'Configure exam rules before uploading';end if;
  if nullif(p_config->>'exam_rule_version_id','') is not null and selected_rule_id is distinct from (p_config->>'exam_rule_version_id')::uuid then raise exception 'Exam rules changed; validate the upload again';end if;
  if selected_rule_id is not null then
   select * into selected_rule from public.exam_rule_versions r where r.id=selected_rule_id and r.stage_id=fp.stage_id and r.pattern_revision=fp.revision;
   if not found then raise exception 'Rule version does not match the selected pattern revision';end if;
  end if;
  if n<>fp.total_questions then raise exception 'This stage requires exactly % questions, found %',fp.total_questions,n;end if;
  sid:=nullif(p_config->>'pattern_subject_id','')::uuid;
  if fp.audience_paper_id is not null then
   if not exists(select 1 from public.subjects where id=sid and paper_id=fp.audience_paper_id and exam_id=eid and is_active) then raise exception 'Select the subject for this mock';end if;
  elsif sid is not null then raise exception 'This pattern does not use a subject choice';end if;
  for blk in select value from jsonb_array_elements(fp.blocks) loop
   resolved_pid:=(blk->>'paper_id')::uuid;resolved_sid:=coalesce(nullif(blk->>'subject_id','')::uuid,sid);
   if not exists(select 1 from public.papers pa join public.subjects su on su.paper_id=pa.id where pa.id=resolved_pid and pa.stage_id=(p_config->>'pattern_stage_id')::uuid and pa.exam_id=eid and pa.is_active and su.id=resolved_sid and su.exam_id=eid and su.is_active) then raise exception 'Paper or subject in saved pattern is no longer available';end if;
   blocks:=blocks||jsonb_build_array(blk||jsonb_build_object('subject_id',resolved_sid,'subject_name',(select name from public.subjects where id=resolved_sid),'from',upto+1,'to',upto+(blk->>'question_count')::integer));
   upto:=upto+(blk->>'question_count')::integer;
  end loop;
  if upto<>n then raise exception 'Saved pattern has inconsistent question totals';end if;
  snap:=jsonb_build_object('stage_id',stage_id,'stage_name',stage_name,'revision',fp.revision,'duration_minutes',fp.duration_minutes,'total_questions',fp.total_questions,'total_marks',fp.total_marks,'blocks',blocks,'audience_subject_id',sid,'shuffle_groups',fp.shuffle_groups,'max_attempts',fp.max_attempts,'show_solutions',fp.show_solutions,'timing_mode',coalesce(selected_rule.rule_config->>'timing_mode','combined'));
  pid:=fp.audience_paper_id; -- tests requires a paper when an audience subject is set
 else
 select e.code,pa.stage_id into exam_code,stage_id from public.exams e join public.papers pa on pa.exam_id=e.id join public.subjects su on su.paper_id=pa.id and su.exam_id=e.id where e.id=eid and pa.id=pid and su.id=sid and e.is_active and pa.is_active and su.is_active;
 if not found then raise exception 'Select valid exam, paper and subject';end if;
 end if;
 defaults_rule_id:=nullif(p_config->>'mode_default_rule_id','')::uuid;
 if destination='live' then
 select r.id into defaults_rule_id from public.exam_rule_versions r join public.exam_full_length_patterns f on f.stage_id=r.stage_id and f.revision=r.pattern_revision and f.enabled where r.stage_id=stage_id order by r.version_number desc limit 1;
 if defaults_rule_id is null then raise exception 'Configure the exam stage rules before creating a live test';end if;
 if nullif(p_config->>'mode_default_rule_id','') is not null and defaults_rule_id is distinct from (p_config->>'mode_default_rule_id')::uuid then raise exception 'Exam rules changed; validate the upload again';end if;
 end if;
 if defaults_rule_id is not null then
  if destination not in ('live','pyq') then raise exception 'Saved mode defaults here apply to live tests and PYQs only';end if;
  select * into defaults_rule from public.exam_rule_versions r where r.id=defaults_rule_id and r.stage_id=(select pa.stage_id from public.papers pa where pa.id=pid);
  if not found then raise exception 'Mode defaults do not belong to this paper stage';end if;
  mode_defaults:=coalesce(defaults_rule.rule_config->'practice_defaults'->(case when destination='live' then 'live_test' else 'pyq' end),'{}'::jsonb);
  if destination='live' then
 mode_defaults:=jsonb_build_object('duration_minutes',(select duration_minutes from public.exam_stages where id=stage_id),'marks',(select marks_per_correct from public.exam_stages where id=stage_id),'negative_marks',(select negative_marks_per_incorrect from public.exam_stages where id=stage_id),'max_attempts',1,'show_solutions',true)||mode_defaults;
 if mode_defaults->>'duration_minutes' is null or mode_defaults->>'marks' is null or mode_defaults->>'negative_marks' is null then raise exception 'Complete live test marking and duration in exam setup';end if;
 p_config:=p_config||jsonb_build_object('duration_minutes',mode_defaults->>'duration_minutes','marks',mode_defaults->>'marks','negative_marks',mode_defaults->>'negative_marks');
 elsif mode_defaults='{}'::jsonb then raise exception 'No saved defaults for this test mode';end if;
  if mode_defaults ? 'question_count' and n<>(mode_defaults->>'question_count')::integer then raise exception 'Saved mode expects % uploaded questions',(mode_defaults->>'question_count');end if;
  if destination='live' and mode_defaults ? 'max_attempts' and (mode_defaults->>'max_attempts')::integer is distinct from 1 then raise exception 'Live tests currently support one scheduled attempt';end if;
  defaults_attempts:=case when destination='live' then 1 else (mode_defaults->>'max_attempts')::integer end;
  defaults_solutions:=coalesce((mode_defaults->>'show_solutions')::boolean,true);
  -- Explicit test settings may override saved duration and marks; blank fields inherit.
  if nullif(p_config->>'duration_minutes','') is null and mode_defaults ? 'duration_minutes' then p_config:=p_config||jsonb_build_object('duration_minutes',mode_defaults->>'duration_minutes');end if;
  if nullif(p_config->>'marks','') is null and mode_defaults ? 'marks' then p_config:=p_config||jsonb_build_object('marks',mode_defaults->>'marks');end if;
  if nullif(p_config->>'negative_marks','') is null and mode_defaults ? 'negative_marks' then p_config:=p_config||jsonb_build_object('negative_marks',mode_defaults->>'negative_marks');end if;
 end if;
 if destination<>'bank' then
  duration:=case when dynamic_full then fp.duration_minutes else coalesce(nullif(p_config->>'duration_minutes','')::integer,0) end;
  if trim(coalesce(p_config->>'title',''))='' or duration not between 1 and 360 then raise exception 'Test name and duration required (1–360 minutes)';end if;
 end if;
 if destination='live' and (nullif(p_config->>'starts_at','') is null or nullif(p_config->>'ends_at','') is null or (p_config->>'ends_at')::timestamptz<=(p_config->>'starts_at')::timestamptz or (p_config->>'ends_at')::timestamptz<=now()) then raise exception 'Select valid future live-test schedule';end if;
 if destination='pyq' then
  yr:=nullif(p_config->>'year','')::integer;session_name:=trim(coalesce(p_config->>'session',''));shift_name:=trim(coalesce(p_config->>'shift',''));
  if yr is null or yr not between 1900 and 2100 or session_name='' then raise exception 'PYQ year and session required';end if;
  if exists(select 1 from public.tests t where t.exam_id=eid and t.paper_id=pid and t.subject_id=sid and t.pyq_year=yr and lower(coalesce(t.pyq_session,''))=lower(session_name) and lower(coalesce(t.pyq_shift,''))=lower(shift_name) and t.status<>'archived') then raise exception 'This PYQ paper already exists; use Saved tests';end if;
 end if;
 if destination='full_length' and not dynamic_full then
  -- Existing student full-length engine currently supports the UGC NET combined paper.
  if exam_code<>'UGC_NET' or not exists(select 1 from public.papers where id=pid and code='PAPER_2') or n<>150 or duration<>180 then raise exception 'Current full-length engine requires UGC NET Paper 2 subject, 150 questions and 180 minutes';end if;
  select pa.id,su.id into p1,s1 from public.papers pa join public.subjects su on su.paper_id=pa.id and su.is_active where pa.exam_id=eid and pa.code='PAPER_1' and pa.is_active;
  if p1 is null or s1 is null or (select count(*) from public.subjects where paper_id=p1 and is_active)<>1 then raise exception 'Paper 1 subject configuration is ambiguous';end if;
  if not public.full_length_legacy_pattern_matches(eid,p1,pid) then raise exception 'Saved full-length pattern changed. Refresh the uploader and select the current pattern.';end if;
 end if;

 if simple then
  if exists(select 1 from jsonb_each(p_files) ff where ff.key like '@stored:%' or ff.value ? 'mapping_id') then raise exception 'Invalid local image descriptor';end if;
  i:=0;
  for row_item in select value from jsonb_array_elements(p_rows) loop
   i:=i+1;
   if jsonb_typeof(row_item) is distinct from 'object' then raise exception 'Invalid question row %',i;end if;
   if exists(select 1 from jsonb_each_text(row_item) x where x.key not in ('question_key','question_number','unit','topic','question_format','group_id','group_order','stimulus','question','list_i','list_ii','assertion','reason','statements','option_a','option_b','option_c','option_d','correct_answer','explanation','difficulty','marks','negative_marks','question_image','explanation_image','expected_kind','expected_version') and nullif(trim(x.value),'') is not null) then raise exception 'Row % contains unsupported fields; use simplified workbook or legacy importer',i;end if;
   row_item:=(row_item-'question_number')||jsonb_build_object('question_number',i);
   keytext:=trim(coalesce(row_item->>'question_key',''));
   if keytext='' then raise exception 'Question key missing in row %',i;end if;
   if exists(select 1 from jsonb_each_text(row_item) x where x.key in ('question_image','explanation_image') and x.value like '@stored:%') then raise exception 'Reserved image filename';end if;
   if not exists(select 1 from public.questions where question_key=keytext) then
    if exists(select 1 from public.question_image_assets where question_key=keytext group by case when role in ('question','stimulus') then 'visual' else role end having count(*)>1)
    or exists(select 1 from public.question_image_assets where question_key=keytext and role not in ('question','stimulus','explanation')) then
      raise exception 'Key % has multiple or option images in existing storage. Review using legacy uploader; no image will be discarded',keytext;
    end if;
    for ma in select qa.*,o.id object_id from public.question_image_assets qa left join storage.objects o on o.bucket_id=qa.storage_bucket and o.name=qa.storage_path and o.archived_at is null and not coalesce(o.is_delete_marker,false) where qa.question_key=keytext order by qa.role loop
     if destination='live' then raise exception 'Key % has previously stored images. Do not reuse pre-staged legacy images in a confidential live test',keytext;end if;
     if ma.object_id is null or ma.storage_bucket<>'Question Image' or ma.content_type not in ('image/png','image/jpeg','image/webp') or ma.width is null or ma.height is null or ma.width not between 1 and 8192 or ma.height not between 1 and 8192 or ma.width::bigint*ma.height>25000000 then raise exception 'Stored image unavailable or invalid for key %',keytext;end if;
     mapped_field:=case ma.role when 'explanation' then 'explanation_image' else 'question_image' end;
     if nullif(trim(row_item->>mapped_field),'') is not null and trim(row_item->>mapped_field)<>ma.filename then raise exception 'Key % already has a different stored % image',keytext,ma.role;end if;
     token:='@stored:'||md5(ma.storage_path);
     p_files:=jsonb_set(p_files,array[token],jsonb_build_object('path',ma.storage_path,'width',ma.width,'height',ma.height,'mapping_id',ma.id,'filename',ma.filename),true);
     row_item:=jsonb_set(row_item,array[case when ma.role='stimulus' and nullif(trim(row_item->>'group_id'),'') is not null then 'stimulus_image' else mapped_field end],to_jsonb(token),true);
     if ma.role='stimulus' and nullif(trim(row_item->>'group_id'),'') is not null then row_item:=row_item-'question_image';end if;
    end loop;
   end if;
   normalized_rows:=normalized_rows||jsonb_build_array(row_item);
  end loop;
  p_rows:=normalized_rows;normalized_rows:='[]';
  for row_item in select value from jsonb_array_elements(p_rows) loop
   gid:=nullif(trim(row_item->>'group_id'),'');
   if gid is not null and row_item->>'group_order'='1' and nullif(trim(row_item->>'question_image'),'') is not null then
    select count(*) filter(where nullif(trim(x->>'question_image'),'') is not null),count(*) filter(where nullif(trim(x->>'stimulus_image'),'') is not null) into group_visuals,group_count from jsonb_array_elements(p_rows) x where trim(x->>'group_id')=gid;
    if group_visuals=1 and group_count=0 then row_item:=(row_item-'question_image')||jsonb_build_object('stimulus_image',row_item->>'question_image');end if;
   end if;
   normalized_rows:=normalized_rows||jsonb_build_array(row_item);
  end loop;
  p_rows:=normalized_rows;
  if exists(select 1 from jsonb_array_elements(p_rows) x join jsonb_array_elements(p_rows) y on nullif(trim(x->>'explanation_image'),'') in (nullif(trim(y->>'question_image'),''),nullif(trim(y->>'stimulus_image'),''))) then raise exception 'An explanation image cannot also be used as a question image';end if;
  select coalesce(jsonb_agg(distinct name),'[]'::jsonb) into local_required from (select nullif(trim(rr->>kk),'') name from jsonb_array_elements(p_rows) rr cross join unnest(array['question_image','stimulus_image','explanation_image']) kk) xx where name is not null and name not like '@stored:%';
 end if;
 -- Validate original paper numbers and group blocks server-side, not just in browser.
 for row_item in select value from jsonb_array_elements(p_rows) loop
  i:=i+1;qnum:=nullif(row_item->>'question_number','')::integer;
  if qnum is null or qnum<1 or qnum<=previous_num then raise exception 'Question numbers must be unique and in ascending order (row %)',i;end if;previous_num:=qnum;
  gid:=nullif(trim(row_item->>'group_id'),'');gorder:=nullif(row_item->>'group_order','')::integer;
  if (gid is null)<>(gorder is null) or (gorder is not null and gorder<1) then raise exception 'Both group ID and positive group order are required (row %)',i;end if;
 end loop;
 for group_row in select trim(r.value->>'group_id') group_id,count(*) cnt,min(r.ordinality) first_pos,max(r.ordinality) last_pos,array_agg((r.value->>'group_order')::integer order by r.ordinality) orders,count(distinct nullif(trim(r.value->>'stimulus'),'')) texts,count(distinct nullif(trim(r.value->>'stimulus_image'),'')) images,count(*) filter(where nullif(trim(r.value->>'question_image'),'') is not null) per_row_images from jsonb_array_elements(p_rows) with ordinality r(value,ordinality) where nullif(trim(r.value->>'group_id'),'') is not null group by 1 loop
  if group_row.cnt<2 or group_row.last_pos-group_row.first_pos+1<>group_row.cnt or group_row.orders is distinct from array(select generate_series(1,group_row.cnt::integer)) then raise exception 'Group % must be one consecutive block ordered 1,2,3...',group_row.group_id;end if;
  if group_row.texts>1 or group_row.images>1 or (group_row.texts+group_row.images=0 and not (simple and group_row.per_row_images=group_row.cnt)) then raise exception 'Group % has missing or conflicting shared passage/DI content',group_row.group_id;end if;
  if simple and group_row.images>0 and group_row.per_row_images>0 then raise exception 'Group % has shared and individual question images. Use one visual per question',group_row.group_id;end if;
  if dynamic_full and not exists(select 1 from jsonb_array_elements(blocks) b where group_row.first_pos>=(b->>'from')::integer and group_row.last_pos<=(b->>'to')::integer) then raise exception 'Group % crosses a configured section boundary',group_row.group_id;end if;
  if destination='full_length' and not dynamic_full and group_row.first_pos<=50 and group_row.last_pos>50 then raise exception 'Group % crosses the Paper 1/Paper 2 boundary',group_row.group_id;end if;
 end loop;
 i:=0;
 for row_item in select value from jsonb_array_elements(p_rows) loop
  i:=i+1;qid:=null;vid:=null;keytext:=trim(coalesce(row_item->>'question_key',''));gid:=nullif(trim(row_item->>'group_id'),'');gorder:=nullif(row_item->>'group_order','')::integer;
  begin
   if dynamic_full then
    select b into row_block from jsonb_array_elements(blocks) b where i between (b->>'from')::integer and (b->>'to')::integer;
    if not found then raise exception 'Row has no configured section';end if;
    row_pid:=(row_block->>'paper_id')::uuid;row_sid:=(row_block->>'subject_id')::uuid;row_section:=row_block->>'label';
   else
    row_pid:=case when destination='full_length' and i<=50 then p1 else pid end;row_sid:=case when destination='full_length' and i<=50 then s1 else sid end;
    row_section:=(select name from public.papers where id=row_pid);
   end if;
   if keytext='' or length(keytext)>240 or keytext=any(seen_keys) then raise exception 'Missing, repeated or invalid question key';end if;seen_keys:=array_append(seen_keys,keytext);
   fmt:=lower(coalesce(nullif(trim(row_item->>'question_format'),''),'single_mcq'));if fmt='single_choice' then fmt:='single_mcq';end if;
   if fmt not in ('single_mcq','matching','assertion_reason','multiple_statement','chronology','passage','data_interpretation','case_study','numerical') then raise exception 'Invalid question format';end if;
   stem:=trim(coalesce(row_item->>'question',''));if stem='' or length(stem)>50000 then raise exception 'Question text or instruction required';end if;
   if fmt='matching' and (not simple or nullif(trim(row_item->>'list_i'),'') is not null or nullif(trim(row_item->>'list_ii'),'') is not null) then if nullif(trim(row_item->>'list_i'),'') is null or nullif(trim(row_item->>'list_ii'),'') is null then raise exception 'Matching requires both lists in the question text';end if;stem:=stem||chr(10)||chr(10)||'List I:'||chr(10)||(row_item->>'list_i')||chr(10)||chr(10)||'List II:'||chr(10)||(row_item->>'list_ii');end if;
   if fmt='assertion_reason' and (nullif(trim(row_item->>'assertion'),'') is not null or nullif(trim(row_item->>'reason'),'') is not null) then if nullif(trim(row_item->>'assertion'),'') is null or nullif(trim(row_item->>'reason'),'') is null then raise exception 'Both Assertion and Reason are required';end if;stem:=stem||chr(10)||chr(10)||'Assertion (A): '||(row_item->>'assertion')||chr(10)||'Reason (R): '||(row_item->>'reason');end if;
   if fmt in ('multiple_statement','chronology') and nullif(trim(row_item->>'statements'),'') is not null then stem:=stem||chr(10)||chr(10)||(row_item->>'statements');end if;
   shared_text:=nullif(trim(row_item->>'stimulus'),'');shared_image:=nullif(trim(row_item->>'stimulus_image'),'');
   if gid is not null then select max(nullif(trim(r->>'stimulus'),'')),max(nullif(trim(r->>'stimulus_image'),'')) into shared_text,shared_image from jsonb_array_elements(p_rows) r where trim(r->>'group_id')=gid;end if;
   if fmt in ('passage','data_interpretation','case_study') and shared_text is null and shared_image is null and not (simple and nullif(trim(row_item->>'question_image'),'') is not null) then raise exception 'Shared passage/data text or image required';end if;
   opt:=jsonb_build_array(jsonb_build_object('id','A','text',coalesce(row_item->>'option_a','')),jsonb_build_object('id','B','text',coalesce(row_item->>'option_b','')),jsonb_build_object('id','C','text',coalesce(row_item->>'option_c','')),jsonb_build_object('id','D','text',coalesce(row_item->>'option_d','')));
   ans:=jsonb_build_object('correct_option_id',upper(trim(coalesce(row_item->>'correct_answer',''))));if ans->>'correct_option_id' not in ('A','B','C','D') then raise exception 'Correct answer must be A, B, C or D';end if;
   prompt:=jsonb_build_object('stem',jsonb_build_object('text',stem,'html',null),'instructions',fmt,'studio_format',fmt,'assets','[]'::jsonb);
   stim:=case when shared_text is not null or shared_image is not null then jsonb_build_object('text',coalesce(shared_text,''),'assets','[]'::jsonb) else null end;
   exp:=case when nullif(trim(row_item->>'explanation'),'') is not null or nullif(trim(row_item->>'explanation_image'),'') is not null then jsonb_build_object('text',coalesce(row_item->>'explanation',''),'assets','[]'::jsonb) else null end;
   foreach f in array array['question_image','stimulus_image','option_a_image','option_b_image','option_c_image','option_d_image','explanation_image'] loop
    file_name:=case when f='stimulus_image' then shared_image else nullif(trim(row_item->>f),'') end;
    if file_name is null then continue;end if;
    descriptor:=p_files->file_name;if descriptor is null or jsonb_typeof(descriptor) is distinct from 'object' then raise exception 'Missing image file: %',file_name;end if;
    path:=descriptor->>'path';width_px:=(descriptor->>'width')::integer;height_px:=(descriptor->>'height')::integer;
    if path is null or (not (simple and descriptor ? 'mapping_id') and (path not like 'unified/'||req::text||'/%' or path !~ '^unified/[0-9a-f-]{36}/[0-9a-f-]{36}[.](png|jpg|webp)$')) or width_px is null or height_px is null or width_px not between 1 and 8192 or height_px not between 1 and 8192 or width_px::bigint*height_px>25000000 then raise exception 'Invalid image descriptor';end if;
    if p_apply and not (simple and descriptor ? 'mapping_id') then
     select metadata into meta from storage.objects where bucket_id='Question Image' and name=path and archived_at is null and not coalesce(is_delete_marker,false) and (owner_id=actor::text or owner=actor);
     if not found or coalesce(meta->>'mimetype','') not in ('image/png','image/jpeg','image/webp') or coalesce(meta->>'size','') !~ '^[0-9]{1,9}$' then raise exception 'Uploaded image unavailable: %',file_name;end if;
     if (meta->>'size')::bigint not between 1 and 5242880 then raise exception 'Image exceeds 5 MB';end if;
    end if;
    ref:=jsonb_build_object('type','image','storage_bucket','Question Image','storage_path',path,'alt_text',coalesce(descriptor->>'filename',file_name),'width',width_px,'height',height_px);
    if f='question_image' then prompt:=jsonb_set(prompt,'{assets}',jsonb_build_array(ref));
    elsif f='stimulus_image' then stim:=jsonb_set(stim,'{assets}',jsonb_build_array(ref));
    elsif f='explanation_image' then exp:=jsonb_set(exp,'{assets}',jsonb_build_array(ref));
    else idx:=ascii(upper(substr(f,8,1)))-65;opt:=jsonb_set(opt,array[idx::text,'assets'],jsonb_build_array(ref),true);end if;
   end loop;
   if exists(select 1 from jsonb_array_elements(opt) o where trim(coalesce(o->>'text',''))='' and coalesce(jsonb_array_length(o->'assets'),0)=0) then raise exception 'All four options require text or an image';end if;
   dif:=lower(coalesce(nullif(trim(row_item->>'difficulty'),''),'moderate'));if dif not in ('easy','moderate','hard') then raise exception 'Invalid difficulty';end if;
   if dynamic_full then
    marks:=(row_block->>'marks')::numeric;neg:=(row_block->>'negative_marks')::numeric;
    if (nullif(row_item->>'marks','') is not null and (row_item->>'marks')::numeric<>marks) or (nullif(row_item->>'negative_marks','') is not null and (row_item->>'negative_marks')::numeric<>neg) then raise exception 'Marks must match the saved section pattern; leave marks blank to inherit';end if;
   else
    marks:=coalesce(nullif(row_item->>'marks','')::numeric,nullif(p_config->>'marks','')::numeric,2);neg:=coalesce(nullif(row_item->>'negative_marks','')::numeric,nullif(p_config->>'negative_marks','')::numeric,0);
    if destination='live' and (marks<>(p_config->>'marks')::numeric or neg<>(p_config->>'negative_marks')::numeric) then raise exception 'Live test marks must match saved exam defaults; leave Excel marks blank to inherit';end if;
   end if;
   if marks<=0 or marks>100 or neg<0 or neg>marks then raise exception 'Invalid marks';end if;
   if destination='full_length' and not dynamic_full and (marks<>2 or neg<>0) then raise exception 'UGC NET full-length requires 2 marks and no negative marking';end if;
   unit_id_val:=null;topic_id_val:=null;
   if nullif(trim(row_item->>'unit'),'') is not null then select case when count(*)=1 then (array_agg(id))[1] else null end into unit_id_val from public.units where subject_id=row_sid and is_active and (lower(name)=lower(trim(row_item->>'unit')) or unit_number::text=trim(row_item->>'unit'));if unit_id_val is null then raise exception 'Unit not found or ambiguous';end if;end if;
   if nullif(trim(row_item->>'topic'),'') is not null then select case when count(*)=1 then (array_agg(id))[1] else null end into topic_id_val from public.topics where unit_id=unit_id_val and is_active and lower(name)=lower(trim(row_item->>'topic'));if topic_id_val is null then raise exception 'Topic not found or ambiguous in unit';end if;end if;
   content_key:=row_sid::text||'|'||lower(regexp_replace(stem,'\s+',' ','g'))||'|'||lower(regexp_replace(coalesce(shared_text,''),'\s+',' ','g'))||'|'||coalesce(shared_image,'');
   if content_key=any(seen_content) then raise exception 'Repeated question content in workbook';end if;seen_content:=array_append(seen_content,content_key);
   select * into q from public.questions where question_key=keytext for share;
   if found then qid:=q.id;
   else
    select count(*),(array_agg(qq.id))[1] into match_count,match_id from public.questions qq join public.question_answer_keys kk on kk.question_id=qq.id join public.question_versions vv on vv.id=kk.current_version_id where qq.subject_id=row_sid and lower(regexp_replace(trim(coalesce(vv.prompt#>>'{stem,text}','')),'\s+',' ','g'))=lower(regexp_replace(stem,'\s+',' ','g')) and lower(regexp_replace(trim(coalesce(vv.stimulus->>'text','')),'\s+',' ','g'))=lower(regexp_replace(coalesce(shared_text,''),'\s+',' ','g'));
    if match_count>1 then raise exception 'Multiple matching bank questions; review duplicates first';end if;
    if match_count=1 then qid:=match_id;select * into q from public.questions where id=qid for share;end if;
   end if;
   if qid is not null then
    if q.exam_id<>eid or q.paper_id<>row_pid or q.subject_id<>row_sid or q.status='archived' or q.question_type<>'single_choice' then raise exception 'Bank question has incompatible context or status';end if;
    if destination<>'bank' and q.status<>'approved' then raise exception 'Matching bank question must be approved before reuse in another test';end if;
    if destination<>'bank' and exists(select 1 from public.test_questions tq join public.tests t on t.id=tq.test_id where tq.question_id=qid and t.mode='live' and t.status='published' and t.ends_at>now()) then raise exception 'Question reserved for active/upcoming live test';end if;
    select * into k from public.question_answer_keys where question_id=qid;select * into v from public.question_versions where id=k.current_version_id and question_id=qid;
    if not found or not exists(select 1 from public.question_version_answer_keys where question_version_id=v.id) then raise exception 'Current version unavailable';end if;
    if regexp_replace(trim(coalesce(v.prompt#>>'{stem,text}','')),'\s+',' ','g')<>regexp_replace(stem,'\s+',' ','g') or regexp_replace(trim(coalesce(v.stimulus->>'text','')),'\s+',' ','g')<>regexp_replace(coalesce(shared_text,''),'\s+',' ','g') or k.answer_key->>'correct_option_id' is distinct from ans->>'correct_option_id' or (select jsonb_agg(jsonb_build_object('id',o->>'id','text',trim(coalesce(o->>'text',''))) order by o->>'id') from jsonb_array_elements(v.options) o) is distinct from (select jsonb_agg(jsonb_build_object('id',o->>'id','text',trim(coalesce(o->>'text',''))) order by o->>'id') from jsonb_array_elements(opt) o) then raise exception 'Matching bank question has different content/options/answer; correct it in Question Bank';end if;
    if jsonb_array_length(prompt->'assets')>0 or coalesce(jsonb_array_length(stim->'assets'),0)>0 or coalesce(jsonb_array_length(exp->'assets'),0)>0 or exists(select 1 from jsonb_array_elements(opt) o where coalesce(jsonb_array_length(o->'assets'),0)>0) or coalesce(jsonb_array_length(v.prompt->'assets'),0)>0 or coalesce(jsonb_array_length(v.stimulus->'assets'),0)>0 or exists(select 1 from jsonb_array_elements(v.options) o where coalesce(jsonb_array_length(o->'assets'),0)>0) then raise exception 'Image-bearing duplicate requires manual review; existing images are not replaced';end if;
    if (gid is null)<>(q.stimulus_group_id is null) or gorder is distinct from q.stimulus_group_order then raise exception 'Matching bank question has different passage grouping';end if;
    if unit_id_val is not null and unit_id_val is distinct from q.unit_id or topic_id_val is not null and topic_id_val is distinct from q.topic_id then raise exception 'Matching bank question has different unit/topic';end if;
    if nullif(trim(row_item->>'explanation'),'') is not null and trim(row_item->>'explanation') is distinct from trim(coalesce(v.explanation->>'text','')) then raise exception 'Matching bank question has a different explanation';end if;
    if qid=any(seen_ids) then raise exception 'Same bank question appears twice';end if;seen_ids:=array_append(seen_ids,qid);
    kind:='reuse';vid:=v.id;found_group:=q.stimulus_group_id;
   else
    if not simple and exists(select 1 from public.question_image_assets where question_key=keytext) then raise exception 'Key has pre-staged legacy images; use legacy upload to preserve mapping';end if;
    kind:='new';found_group:=null;
   end if;
   if p_apply and (row_item->>'expected_kind' is distinct from kind or (kind='reuse' and row_item->>'expected_version' is distinct from vid::text)) then raise exception 'Bank changed since validation; validate again';end if;
   plans:=plans||jsonb_build_array(jsonb_build_object('row',i,'kind',kind,'key',case when kind='reuse' then q.question_key else keytext end,'qid',qid,'vid',vid,'paper_id',row_pid,'subject_id',row_sid,'section_title',row_section,'unit_id',unit_id_val,'topic_id',topic_id_val,'group_id',gid,'group_order',gorder,'existing_group',found_group,'difficulty',dif,'marks',marks,'negative_marks',neg,'prompt',prompt,'stimulus',stim,'options',opt,'explanation',exp,'answer',ans));
   report:=report||jsonb_build_array(jsonb_build_object('row',i,'question_number',row_item->>'question_number','question_key',case when kind='reuse' then q.question_key else keytext end,'kind',kind,'version_id',vid,'question_image',coalesce(prompt#>>'{assets,0,alt_text}',stim#>>'{assets,0,alt_text}'),'explanation_image',exp#>>'{assets,0,alt_text}','stored_question_image',coalesce(prompt#>>'{assets,0,storage_path}',stim#>>'{assets,0,storage_path}') is not null and coalesce(prompt#>>'{assets,0,storage_path}',stim#>>'{assets,0,storage_path}') not like 'unified/'||req::text||'/%','stored_explanation_image',exp#>>'{assets,0,storage_path}' is not null and exp#>>'{assets,0,storage_path}' not like 'unified/'||req::text||'/%'));
  exception when others then
   if p_apply then raise exception 'Question %: %',row_item->>'question_number',SQLERRM;end if;
   report:=report||jsonb_build_array(jsonb_build_object('row',i,'question_number',row_item->>'question_number','question_key',keytext,'kind','invalid','message',SQLERRM));
  end;
 end loop;
 -- A group is reused only if every member belongs to the same complete old group.
 for group_row in select r->>'group_id' gid,count(*) cnt,count(*) filter(where r->>'kind'='new') added,count(distinct r->>'existing_group') groups,min(r->>'existing_group') existing_id from jsonb_array_elements(plans) r where r->>'group_id' is not null group by 1 loop
  if group_row.added<>group_row.cnt and (group_row.added<>0 or group_row.groups<>1 or (select count(*) from public.questions where stimulus_group_id=group_row.existing_id)<>group_row.cnt) then raise exception 'Group % partially matches bank content; review the complete group rather than merging automatically',group_row.gid;end if;
 end loop;
 if not p_apply then return jsonb_build_object('rows',report,'errors',(select count(*) from jsonb_array_elements(report) r where r->>'kind'='invalid'),'applied',false,'local_files_required',local_required,'full_length_pattern',snap,'exam_rule_version_id',selected_rule_id,'rule_timing_mode',coalesce(selected_rule.rule_config->>'timing_mode','combined'),'mode_default_rule_id',defaults_rule_id,'mode_defaults',mode_defaults);end if;
 src:=case when destination='pyq' then 'previous_year' when destination='live' then 'live_test' else 'admin_created' end;
 for plan in select value from jsonb_array_elements(plans) loop
  if plan->>'kind'='new' then
   gid:=plan->>'group_id';group_prefix:=case when gid is not null then 'U-'||req::text||'-'||md5(gid) else null end;
   qid:=public.admin_create_question(jsonb_build_object('exam_id',eid,'paper_id',plan->>'paper_id','subject_id',plan->>'subject_id','unit_id',plan->>'unit_id','topic_id',plan->>'topic_id','question_key',case when simple then null else plan->>'key' end,'question_type','single_choice','difficulty',plan->>'difficulty','stimulus_group_id',group_prefix,'stimulus_group_order',plan->>'group_order','source_type',src,'source_year',yr,'source_label',case when destination='pyq' then concat_ws(' ',yr::text,session_name,shift_name) else nullif(p_config->>'title','') end),jsonb_build_object('prompt',plan->'prompt','options',plan->'options','stimulus',plan->'stimulus','explanation',plan->'explanation','default_marks',plan->'marks','default_negative_marks',plan->'negative_marks'),plan->'answer');
   if simple then
    update public.questions set question_key=plan->>'key' where id=qid;
    for img in
     select 'question' role,x ref from jsonb_array_elements(coalesce(nullif(plan#>'{prompt,assets}','null'::jsonb),'[]'::jsonb)) x
     union all select 'stimulus',x from jsonb_array_elements(coalesce(nullif(plan#>'{stimulus,assets}','null'::jsonb),'[]'::jsonb)) x
     union all select 'explanation',x from jsonb_array_elements(coalesce(nullif(plan#>'{explanation,assets}','null'::jsonb),'[]'::jsonb)) x
    loop
     if not exists(select 1 from public.question_image_assets qa where qa.question_key=plan->>'key' and qa.storage_path=img.ref->>'storage_path') then
      imgname:=img.ref->>'alt_text';imgtype:=case when lower(img.ref->>'storage_path') like '%.png' then 'image/png' when lower(img.ref->>'storage_path') like '%.webp' then 'image/webp' else 'image/jpeg' end;
      insert into public.question_image_assets(batch_id,question_key,question_number,role,filename,storage_bucket,storage_path,width,height,content_type,uploaded_by)
      values(req::text||':'||qid::text,plan->>'key',(plan->>'row')::integer,img.role,imgname,'Question Image',img.ref->>'storage_path',(img.ref->>'width')::integer,(img.ref->>'height')::integer,imgtype,actor);
     end if;
    end loop;
   end if;
   new_ids:=array_append(new_ids,qid);
  end if;
 end loop;
 if destination<>'bank' then
  insert into public.tests(exam_id,paper_id,subject_id,title,mode,creation_type,status,duration_seconds,total_marks,instructions,starts_at,ends_at,result_visibility,max_attempts,shuffle_questions,shuffle_options,show_solutions,created_by,test_category,pyq_year,pyq_session,pyq_shift,full_length_pattern)
  values(eid,pid,sid,trim(p_config->>'title'),case when destination='live' then 'live'::public.test_mode else 'practice'::public.test_mode end,'admin','draft',duration*60,0,'[]'::jsonb,case when destination='live' then (p_config->>'starts_at')::timestamptz else null end,case when destination='live' then (p_config->>'ends_at')::timestamptz else null end,case when destination='live' then 'after_window' else 'after_submission' end,case when destination='live' then 1 when dynamic_full then fp.max_attempts else defaults_attempts end,false,false,case when dynamic_full then fp.show_solutions else defaults_solutions end,actor,case when destination='full_length' then 'full_length' else 'regular' end,yr,session_name,shift_name,snap) returning id into test_id;
  i:=0;for plan in select value from jsonb_array_elements(plans) loop
   i:=i+1;select qq.id,kk.current_version_id into qid,vid from public.questions qq join public.question_answer_keys kk on kk.question_id=qq.id where qq.question_key=plan->>'key';
   if qid is null or vid is null then raise exception 'Question save not confirmed';end if;
   insert into public.test_questions(test_id,question_id,question_version_id,section_title,position,marks,negative_marks,is_compulsory)
   values(test_id,qid,vid,plan->>'section_title',i,(plan->>'marks')::numeric,(plan->>'negative_marks')::numeric,true) returning id into tqid;
   insert into public.test_question_answer_keys(test_question_id,answer_key,evaluation_rules) select tqid,answer_key,evaluation_rules from public.question_version_answer_keys where question_version_id=vid;
   if not found then raise exception 'Answer snapshot unavailable';end if;total:=total+(plan->>'marks')::numeric;
  end loop;
  if dynamic_full and total<>fp.total_marks then raise exception 'Test marks do not match configured pattern';end if;
  update public.tests set total_marks=total,mode_default_rule_id=defaults_rule_id where id=test_id;
  if selected_rule_id is not null then perform public.admin_attach_exam_rule_version(test_id,selected_rule_id);end if;
  -- Reuse existing draft publish guard and live-question reservation.
  insert into public.admin_audit_logs(admin_id,action,entity_type,entity_id,details) values(actor,'test_excel_draft_created','test',test_id,jsonb_build_object('question_count',n,'new_question_ids',to_jsonb(new_ids),'unified',true,'destination',destination));
 end if;
 result:=jsonb_build_object('applied',true,'rows',report,'test_id',test_id,'question_count',n,'new_questions',cardinality(new_ids),'reused_questions',n-cardinality(new_ids));
 insert into public.admin_audit_logs(admin_id,action,entity_type,entity_id,details) values(actor,'unified_question_upload','question_upload',req,jsonb_build_object('signature',sig,'result',result,'destination',destination));
 return result;
end $function$;
CREATE OR REPLACE FUNCTION public.admin_save_exam_rule_version(p_stage_id uuid, p_expected_rule_id uuid, p_rules jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare actor uuid:=auth.uid(); fp public.exam_full_length_patterns%rowtype; prev public.exam_rule_versions%rowtype; saved public.exam_rule_versions%rowtype;
 mode text; w jsonb; c jsonb; d jsonb; k text; unit text; threshold numeric; total_seconds integer:=0; n integer:=0; label text; expected_labels text[]; actual_labels text[]:='{}'; seen text[]:='{}'; namekey text; section_max numeric; section_rule record; lang text; cfg jsonb; normalized_windows jsonb:='[]';
begin
 perform question_report_private.require_admin();
 if jsonb_typeof(p_rules) is distinct from 'object' or pg_column_size(p_rules)>100000 then raise exception 'Invalid rule configuration';end if;
 if exists(select 1 from jsonb_object_keys(p_rules) x where x not in ('timing_mode','windows','languages','qualification','practice_defaults')) then raise exception 'Unsupported rule field; question caps and mandatory answers are not supported';end if;
 select * into fp from public.exam_full_length_patterns where stage_id=p_stage_id for share;
 if not found then raise exception 'Configure the full-length pattern first';end if;
 perform pg_advisory_xact_lock(hashtextextended('exam-rule:'||p_stage_id::text,0));
 select * into prev from public.exam_rule_versions where stage_id=p_stage_id order by version_number desc limit 1;
 if prev.id is distinct from p_expected_rule_id then raise exception 'Rule version changed. Reload before saving';end if;
 if prev.pattern_revision<>fp.revision then raise exception 'Pattern revision changed';end if;
 mode:=coalesce(p_rules->>'timing_mode','combined');
 if mode not in ('combined','per_paper','per_section') then raise exception 'Invalid timing mode';end if;
 if jsonb_typeof(coalesce(p_rules->'windows','[]'::jsonb))<>'array' or jsonb_typeof(coalesce(p_rules->'languages','["en"]'::jsonb))<>'array' or jsonb_typeof(coalesce(p_rules->'qualification','[]'::jsonb))<>'array' or jsonb_typeof(coalesce(p_rules->'practice_defaults','{}'::jsonb))<>'object' then raise exception 'Invalid rule fields';end if;
 if mode='combined' then
  if jsonb_array_length(coalesce(p_rules->'windows','[]'::jsonb))<>0 then raise exception 'Combined timer does not use separate windows';end if;
 else
  if mode='per_section' then select array_agg(x->>'label' order by ord) into expected_labels from jsonb_array_elements(fp.blocks) with ordinality as j(x,ord);
  else
   select array_agg(pid order by first_pos) into expected_labels from (select x->>'paper_id' pid,min(ord) first_pos from jsonb_array_elements(fp.blocks) with ordinality j(x,ord) group by x->>'paper_id') q;
   if exists(select 1 from (select x->>'paper_id' pid,min(ord) lo,max(ord) hi,count(*) ct from jsonb_array_elements(fp.blocks) with ordinality j(x,ord) group by x->>'paper_id') y where hi-lo+1<>ct) then raise exception 'Paper timer requires contiguous paper blocks';end if;
  end if;
  for w in select value from jsonb_array_elements(p_rules->'windows') loop
   n:=n+1;label:=w->>'key';
   if jsonb_typeof(w) is distinct from 'object' or label is distinct from expected_labels[n] or (w->>'seconds')::integer is null or (w->>'seconds')::integer not between 1 and 21600 then raise exception 'Windows must match ordered papers/sections with positive seconds';end if;
   normalized_windows:=normalized_windows||jsonb_build_array(jsonb_build_object('key',label,'seconds',(w->>'seconds')::integer,'offset_seconds',total_seconds));
   total_seconds:=total_seconds+(w->>'seconds')::integer;
  end loop;
  if n<>cardinality(expected_labels) or total_seconds<>fp.duration_minutes*60 then raise exception 'Separate timers must cover each paper/section exactly once and equal total duration';end if;
 end if;
 if jsonb_array_length(coalesce(p_rules->'languages','["en"]'::jsonb)) not between 1 and 20 then raise exception 'Select at least one language';end if;
 for lang in select jsonb_array_elements_text(coalesce(p_rules->'languages','["en"]'::jsonb)) loop
  if lang !~ '^[a-z]{2,3}(-[A-Za-z0-9]{2,8}){0,3}$' or lang=any(actual_labels) then raise exception 'Invalid or duplicate language code';end if; actual_labels:=array_append(actual_labels,lang);
 end loop;
 if jsonb_array_length(coalesce(p_rules->'qualification','[]'::jsonb))>200 then raise exception 'Too many qualification rules';end if;
 for c in select value from jsonb_array_elements(coalesce(p_rules->'qualification','[]'::jsonb)) loop
  if jsonb_typeof(c) is distinct from 'object' or coalesce(trim(c->>'goal'),'')='' or length(c->>'goal')>100 or coalesce(trim(c->>'category'),'')='' or length(c->>'category')>100 then raise exception 'Qualification requires goal and category';end if;
  namekey:=lower(trim(c->>'goal'))||':'||lower(trim(c->>'category'));if namekey=any(seen) then raise exception 'Duplicate qualification goal/category';end if;seen:=array_append(seen,namekey);
  unit:=c->>'unit';threshold:=(c->>'minimum')::numeric;
  if unit is null or unit not in ('marks','percentage') or threshold is null or threshold<0 or threshold>(case when unit='percentage' then 100 else fp.total_marks end) then raise exception 'Invalid overall qualifying threshold';end if;
  if jsonb_typeof(coalesce(c->'section_minimums','{}'::jsonb))<>'object' then raise exception 'Section minimums must be an object';end if;
  for section_rule in select * from jsonb_each_text(coalesce(c->'section_minimums','{}'::jsonb)) loop
   select (x->>'question_count')::integer*(x->>'marks')::numeric into section_max from jsonb_array_elements(fp.blocks)x where x->>'label'=section_rule.key;
   if not found or section_rule.value is null or section_rule.value::numeric<0 or section_rule.value::numeric>section_max then raise exception 'Invalid section qualifying marks';end if;
  end loop;
 end loop;
 for k,d in select * from jsonb_each(coalesce(p_rules->'practice_defaults','{}'::jsonb)) loop
  if k not in ('quick_practice','smart_quiz','custom_test','live_test','pyq','full_length') or jsonb_typeof(d)<>'object' then raise exception 'Invalid test mode defaults';end if;
  if exists(select 1 from jsonb_object_keys(d) x where x not in ('question_count','duration_minutes','marks','negative_marks','max_attempts','show_solutions')) then raise exception 'Unsupported default field';end if;
  if d ? 'question_count' and ((d->>'question_count')::integer is null or (d->>'question_count')::integer not between 1 and 300) then raise exception 'Invalid default question count';end if;
  if d ? 'duration_minutes' and ((d->>'duration_minutes')::integer is null or (d->>'duration_minutes')::integer not between 1 and 360) then raise exception 'Invalid default duration';end if;
  if d ? 'marks' and ((d->>'marks')::numeric is null or (d->>'marks')::numeric not between 0.01 and 100) then raise exception 'Invalid default marking';end if;
  if d ? 'negative_marks' and ((d->>'negative_marks')::numeric is null or (d->>'negative_marks')::numeric<0 or (d->>'negative_marks')::numeric>coalesce((d->>'marks')::numeric,100)) then raise exception 'Invalid default negative marking';end if;
  if d ? 'max_attempts' and d->>'max_attempts' is not null and (d->>'max_attempts')::integer not between 1 and 100 then raise exception 'Invalid test reattempt limit';end if;
  if d ? 'show_solutions' and jsonb_typeof(d->'show_solutions')<>'boolean' then raise exception 'Invalid solution visibility';end if;
 end loop;
 cfg:=private.default_exam_rule_config()||jsonb_build_object('timing_mode',mode,'windows',normalized_windows,'languages',coalesce(p_rules->'languages','["en"]'::jsonb),'qualification',coalesce(p_rules->'qualification','[]'::jsonb),'practice_defaults',coalesce(p_rules->'practice_defaults','{}'::jsonb));
 insert into public.exam_rule_versions(stage_id,pattern_revision,version_number,pattern_snapshot,rule_config,created_by)
 values(p_stage_id,fp.revision,prev.version_number+1,to_jsonb(fp)-'updated_by',cfg,actor) returning * into saved;
 insert into public.admin_audit_logs(admin_id,action,entity_type,entity_id,details) values(actor,'exam_rule_version_created','exam_stage',p_stage_id,jsonb_build_object('rule_id',saved.id,'version',saved.version_number));
 return to_jsonb(saved)-'created_by';
end $function$;
CREATE OR REPLACE FUNCTION public.student_start_assessment(p_request jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare actor uuid:=auth.uid(); req uuid; mode text; eid uuid; stid uuid; rule public.exam_rule_versions%rowtype; cfg jsonb:='{}'; defaults jsonb:='{}';
 paper_ids uuid[]; subject_ids uuid[]; unit_ids uuid[]; topic_ids uuid[]; years integer[];
 lang text; diff text; src text; target integer; duration integer; marks_override numeric; neg_override numeric; chosen uuid[]; v_count integer; total numeric; tid uuid; aid uuid; prior public.tests%rowtype; prior_aid uuid; normalized jsonb; n integer; solutions boolean; attempts integer; actual_paper uuid; actual_subject uuid; title text; timing text;
begin
 if actor is null then raise exception 'Authentication required' using errcode='28000';end if;
 if jsonb_typeof(p_request) is distinct from 'object' or pg_column_size(p_request)>50000 then raise exception 'Invalid assessment request';end if;
 if exists(select 1 from jsonb_object_keys(p_request) k where k not in ('request_id','mode','exam_id','stage_id','rule_id','paper_ids','subject_ids','unit_ids','topic_ids','years','language','difficulty','source','question_count','duration_seconds','timing')) then raise exception 'Unsupported assessment field';end if;
 req:=(p_request->>'request_id')::uuid;mode:=p_request->>'mode';eid:=(p_request->>'exam_id')::uuid;stid:=(p_request->>'stage_id')::uuid;
 if req is null or mode is null or mode not in ('quick_practice','smart_quiz','custom_test') or eid is null or stid is null then raise exception 'Select assessment mode, exam, stage and request ID';end if;
 if not public.student_context_allowed(eid,null,null) or not exists(select 1 from public.exam_stages s where s.id=stid and s.exam_id=eid) then raise exception 'Exam or stage unavailable for your profile';end if;
 perform pg_advisory_xact_lock(hashtextextended(actor::text||':assessment:'||req::text,0));
 select * into prior from public.tests where created_by=actor and assessment_request_id=req;
 if found then
  if prior.assessment_config->'request' is distinct from p_request then raise exception 'Request ID already used with different settings';end if;
  select a.id into prior_aid from public.test_attempts a where a.test_id=prior.id and a.student_id=actor order by a.attempt_number limit 1;
  return jsonb_build_object('test_id',prior.id,'attempt_id',prior_aid,'question_count',(select count(*) from public.test_questions where test_id=prior.id),'duration_seconds',prior.duration_seconds,'replayed',true,'timing_mode',coalesce(prior.assessment_config->>'timing','timed'));
 end if;
 -- Same advisory lock used by main publication paths, so new generated tests cannot race with normal live publication.
 perform pg_advisory_xact_lock(hashtextextended('phase1:publish:'||eid::text,0));
 if nullif(p_request->>'rule_id','') is not null then
  select r.* into rule from public.exam_rule_versions r join public.exam_full_length_patterns f on f.stage_id=r.stage_id and f.revision=r.pattern_revision and f.enabled where r.id=(p_request->>'rule_id')::uuid and r.stage_id=stid;
  if not found then raise exception 'Rule version unavailable for this stage';end if;
 else
  select r.* into rule from public.exam_rule_versions r join public.exam_full_length_patterns f on f.stage_id=r.stage_id and f.revision=r.pattern_revision and f.enabled where r.stage_id=stid order by r.version_number desc limit 1;
 end if;
 if rule.id is null then raise exception 'Exam stage rules are not configured';end if;
 cfg:=coalesce(rule.rule_config,'{}'::jsonb);defaults:=jsonb_strip_nulls(jsonb_build_object('marks',(select marks_per_correct from public.exam_stages where id=stid),'negative_marks',(select negative_marks_per_incorrect from public.exam_stages where id=stid)))||coalesce(cfg->'practice_defaults'->mode,'{}'::jsonb);
 for n in 1..5 loop
  if (p_request ? (array['paper_ids','subject_ids','unit_ids','topic_ids','years'])[n]) and (jsonb_typeof(p_request->(array['paper_ids','subject_ids','unit_ids','topic_ids','years'])[n]) is distinct from 'array') then raise exception 'Filters must be arrays';end if;
  if jsonb_array_length(coalesce(p_request->(array['paper_ids','subject_ids','unit_ids','topic_ids','years'])[n],'[]'::jsonb))>300 then raise exception 'Too many filter values';end if;
 end loop;
 select coalesce(array_agg(distinct x::uuid),'{}') into paper_ids from jsonb_array_elements_text(coalesce(p_request->'paper_ids','[]')) x;
 select coalesce(array_agg(distinct x::uuid),'{}') into subject_ids from jsonb_array_elements_text(coalesce(p_request->'subject_ids','[]')) x;
 select coalesce(array_agg(distinct x::uuid),'{}') into unit_ids from jsonb_array_elements_text(coalesce(p_request->'unit_ids','[]')) x;
 select coalesce(array_agg(distinct x::uuid),'{}') into topic_ids from jsonb_array_elements_text(coalesce(p_request->'topic_ids','[]')) x;
 select coalesce(array_agg(distinct x::integer),'{}') into years from jsonb_array_elements_text(coalesce(p_request->'years','[]')) x;
 if exists(select 1 from unnest(paper_ids) x where x is null or not exists(select 1 from public.papers p where p.id=x and p.stage_id=stid and public.student_context_allowed(eid,p.id,null))) then raise exception 'Invalid paper filter';end if;
 if exists(select 1 from unnest(subject_ids) x where x is null or not exists(select 1 from public.subjects s join public.papers p on p.id=s.paper_id where s.id=x and p.stage_id=stid and (cardinality(paper_ids)=0 or p.id=any(paper_ids)) and public.student_context_allowed(eid,p.id,s.id))) then raise exception 'Invalid subject filter';end if;
 if exists(select 1 from unnest(unit_ids) x where x is null or not exists(select 1 from public.units u join public.subjects s on s.id=u.subject_id join public.papers p on p.id=s.paper_id where u.id=x and u.is_active and p.stage_id=stid and (cardinality(paper_ids)=0 or p.id=any(paper_ids)) and (cardinality(subject_ids)=0 or s.id=any(subject_ids)) and public.student_context_allowed(eid,p.id,s.id))) then raise exception 'Invalid unit filter';end if;
 if exists(select 1 from unnest(topic_ids) x where x is null or not exists(select 1 from public.topics tp join public.units u on u.id=tp.unit_id join public.subjects s on s.id=u.subject_id join public.papers p on p.id=s.paper_id where tp.id=x and tp.is_active and u.is_active and p.stage_id=stid and (cardinality(paper_ids)=0 or p.id=any(paper_ids)) and (cardinality(subject_ids)=0 or s.id=any(subject_ids)) and (cardinality(unit_ids)=0 or u.id=any(unit_ids)) and public.student_context_allowed(eid,p.id,s.id))) then raise exception 'Invalid topic filter';end if;
 src:=coalesce(p_request->>'source','all');diff:=coalesce(p_request->>'difficulty','mixed');lang:=nullif(p_request->>'language','');
 if src not in ('all','pyq','expected','unattempted','incorrect','bookmarked') or diff not in ('mixed','easy','moderate','hard') then raise exception 'Invalid source or difficulty';end if;
 if exists(select 1 from unnest(years) y where y is null or y not between 1900 and 2100) or (cardinality(years)>0 and src<>'pyq') then raise exception 'Year filters require PYQ source';end if;
 if lang is not null and (length(lang)>32 or (cfg ? 'languages' and not (cfg->'languages' ? lang))) then raise exception 'Language is not configured for this stage';end if;
 target:=coalesce((p_request->>'question_count')::integer,(defaults->>'question_count')::integer,case when mode='quick_practice' then 10 when mode='smart_quiz' then 20 else 50 end);
 timing:=coalesce(p_request->>'timing','timed');
 if timing not in ('timed','untimed') or (timing='untimed' and mode<>'custom_test') then raise exception 'Untimed mode is only supported for custom practice';end if;
 if timing='untimed' and p_request->>'duration_seconds' is not null then raise exception 'Untimed practice must not have a duration';end if;
 duration:=case when timing='untimed' then 0 else coalesce((p_request->>'duration_seconds')::integer,(defaults->>'duration_minutes')::integer*60,target*60) end;
 if target not between 1 and 300 or (timing='timed' and duration not between 60 and 21600) then raise exception 'Use 1–300 questions and a timed duration of 1–360 minutes';end if;
 -- Defaults override per-question defaults only if explicitly configured by admin.
 marks_override:=(defaults->>'marks')::numeric;neg_override:=(defaults->>'negative_marks')::numeric;
 attempts:=(defaults->>'max_attempts')::integer;solutions:=coalesce((defaults->>'show_solutions')::boolean,true);
 with base as materialized (
 select q.id,q.paper_id,q.subject_id,q.unit_id,q.topic_id,q.stimulus_group_id,q.stimulus_group_order,
 q.source_type,q.source_year,
 coalesce(v.default_marks,2) base_marks,coalesce(v.default_negative_marks,0) base_negative
 from public.questions q join public.papers p on p.id=q.paper_id and p.stage_id=stid
 join public.question_answer_keys k on k.question_id=q.id
 join public.question_versions v on v.id=k.current_version_id and v.question_id=q.id
 join public.question_version_answer_keys ak on ak.question_version_id=v.id
 where q.exam_id=eid and q.status='approved' and v.question_type='single_choice' and public.student_context_allowed(eid,q.paper_id,q.subject_id)
 and (cardinality(paper_ids)=0 or q.paper_id=any(paper_ids))
 and (cardinality(subject_ids)=0 or q.subject_id=any(subject_ids))
 and (cardinality(unit_ids)=0 or q.unit_id=any(unit_ids))
 and (cardinality(topic_ids)=0 or q.topic_id=any(topic_ids))
 and (lang is null or q.language_code=lang) and (not (cfg ? 'languages') or cfg->'languages' ? q.language_code) and (q.unit_id is null or exists(select 1 from public.units u where u.id=q.unit_id and u.is_active)) and (q.topic_id is null or exists(select 1 from public.topics tp where tp.id=q.topic_id and tp.is_active))
 and (diff='mixed' or q.difficulty::text=diff)
 and not private.assessment_question_reserved(q.id)
 and coalesce(marks_override,v.default_marks)>0 and coalesce(neg_override,v.default_negative_marks)>=0 and coalesce(neg_override,v.default_negative_marks)<=coalesce(marks_override,v.default_marks)
 and (src<>'expected' or q.source_type='admin_created')
 and (src<>'pyq' or (q.source_type='previous_year' and (cardinality(years)=0 or q.source_year=any(years))) or exists(
 select 1 from public.test_questions tq join public.tests t on t.id=tq.test_id where tq.question_id=q.id and t.exam_id=eid and t.pyq_year is not null and t.status='published' and (cardinality(years)=0 or t.pyq_year=any(years))))
 ), hist as materialized (
 select tq.question_id,count(*) filter(where sr.response is not null and sr.response not in ('null'::jsonb,'""'::jsonb)) answered,
 (array_agg(sr.is_correct order by a.submitted_at desc nulls last,a.id desc) filter(where sr.is_correct is not null))[1] last_correct,
 avg(sr.time_spent_seconds) filter(where sr.time_spent_seconds>0) avg_seconds
 from public.test_attempts a join public.student_responses sr on sr.attempt_id=a.id join public.test_questions tq on tq.id=sr.test_question_id join base b on b.id=tq.question_id
 where a.student_id=actor and public.student_result_released(a.id,true) group by tq.question_id
 ), stats as (
 select b.*,coalesce(h.answered,0) answered,h.last_correct,h.avg_seconds,
 exists(select 1 from public.bookmarks bm where bm.student_id=actor and bm.question_id=b.id) bookmarked,
 avg(case when h.last_correct then 1.0 when h.last_correct=false then 0.0 else null end) over(partition by b.subject_id,coalesce(b.topic_id,b.unit_id,b.id)) topic_accuracy
 from base b left join hist h on h.question_id=b.id
 ), ranked as (
 select s.*,case when mode='smart_quiz' then
 case when s.last_correct=false then 0 when s.topic_accuracy<0.6 then 1 when s.avg_seconds>90 then 2 when s.answered=0 then 3 when s.bookmarked then 4 else 5 end
 else case when s.answered=0 then 0 else 1 end end priority,
 case src when 'unattempted' then s.answered=0 when 'incorrect' then s.last_correct=false when 'bookmarked' then s.bookmarked else true end source_match
 from stats s
 ), eligible as (
 -- Expand history/bookmark groups only within the strict academic, difficulty, language, and provenance pool.
 select r.id,r.priority from ranked r where r.source_match or (r.stimulus_group_id is not null and exists(select 1 from ranked a where a.source_match and a.stimulus_group_id=r.stimulus_group_id and a.paper_id=r.paper_id and a.subject_id=r.subject_id))
 )
 select public.pick_complete_question_groups(array_agg(id order by priority,random()),target) into chosen from eligible;
 v_count:=coalesce(cardinality(chosen),0);
 if v_count=0 then raise exception 'No complete eligible question groups match these filters';end if;
 -- Recheck selected questions under row locks; no stale or partially selected bank versions.
 perform 1 from public.questions q where q.id=any(chosen) order by q.id for share;
 perform 1 from public.question_answer_keys k where k.question_id=any(chosen) order by k.question_id for share;
 if exists(select 1 from public.questions q where q.id=any(chosen) and (q.status<>'approved' or private.assessment_question_reserved(q.id) or not public.student_context_allowed(eid,q.paper_id,q.subject_id))) then raise exception 'Question availability changed; retry';end if;
 select case when count(distinct q.paper_id)=1 then (array_agg(distinct q.paper_id))[1] else null end,
 case when count(distinct q.subject_id)=1 then (array_agg(distinct q.subject_id))[1] else null end
 into actual_paper,actual_subject from public.questions q where q.id=any(chosen);
 if actual_paper is null then actual_subject:=null;end if;
 title:=case mode when 'quick_practice' then 'Quick Practice' when 'smart_quiz' then 'Smart Quiz' else 'Build Your Test' end;
 normalized:=jsonb_build_object('request',p_request,'mode',mode,'stage_id',stid,'requested_count',target,'actual_count',v_count,'timing',timing,'duration_seconds',duration,'defaults',defaults,'rule_id',rule.id);
 insert into public.tests(exam_id,paper_id,subject_id,title,mode,creation_type,status,duration_seconds,total_marks,created_by,published_at,shuffle_questions,shuffle_options,show_solutions,max_attempts,mode_default_rule_id,assessment_request_id,assessment_config)
 values(eid,actual_paper,actual_subject,title,'practice','generated','published',duration,0,actor,now(),false,false,solutions,attempts,rule.id,req,normalized) returning id into tid;
 insert into public.test_questions(test_id,question_id,question_version_id,section_title,position,marks,negative_marks,is_compulsory)
 select tid,c.id,k.current_version_id,p.name,c.ord,coalesce(marks_override,v.default_marks),coalesce(neg_override,v.default_negative_marks),false
 from unnest(chosen) with ordinality c(id,ord) join public.questions q on q.id=c.id join public.papers p on p.id=q.paper_id join public.question_answer_keys k on k.question_id=q.id join public.question_versions v on v.id=k.current_version_id
 order by c.ord;
 insert into public.test_question_answer_keys(test_question_id,answer_key,evaluation_rules)
 select tq.id,ak.answer_key,ak.evaluation_rules from public.test_questions tq join public.question_version_answer_keys ak on ak.question_version_id=tq.question_version_id where tq.test_id=tid;
 if (select count(*) from public.test_questions tq join public.test_question_answer_keys ak on ak.test_question_id=tq.id where tq.test_id=tid)<>v_count then raise exception 'Incomplete assessment snapshot';end if;
 select sum(tq.marks) into total from public.test_questions tq where tq.test_id=tid;
 update public.tests set total_marks=total where id=tid;
 insert into public.test_attempts(test_id,student_id,attempt_number,status,expires_at,max_score) values(tid,actor,1,'in_progress',case when timing='untimed' then null else now()+make_interval(secs=>duration) end,total) returning id into aid;
 insert into public.student_responses(attempt_id,test_question_id,display_position) select aid,tq.id,tq.position from public.test_questions tq where tq.test_id=tid;
 return jsonb_build_object('test_id',tid,'attempt_id',aid,'question_count',v_count,'requested_count',target,'duration_seconds',duration,'total_marks',total,'rule_id',rule.id,'shortfall',target-v_count,'timing_mode',timing);
end $function$;create or replace function public.student_attempt_start_info(p_attempt_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare s uuid:=question_report_private.require_student();a public.test_attempts%rowtype;t public.tests%rowtype;clock jsonb;
begin
 select * into a from public.test_attempts where id=p_attempt_id and student_id=s;
 if not found then raise exception 'Attempt not found';end if;
 select * into t from public.tests where id=a.test_id;
 if a.status<>'in_progress' then return jsonb_build_object('status',a.status,'test_id',t.id);end if;
 if t.status<>'published' then raise exception 'Test unavailable';end if;
 clock:=private.exam_rule_clock(a.id,clock_timestamp());
 return jsonb_build_object('status',a.status,'test_id',t.id,'title',t.title,'duration_seconds',t.duration_seconds,'question_count',(select count(*) from public.test_questions where test_id=t.id),'total_marks',t.total_marks,'timer_started_at',a.timer_started_at,'exam_clock',clock);
end $$;
revoke all on function public.student_attempt_start_info(uuid) from public,anon,authenticated;
grant execute on function public.student_attempt_start_info(uuid) to authenticated;;
