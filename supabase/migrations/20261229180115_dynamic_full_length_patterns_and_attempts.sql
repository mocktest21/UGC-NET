
-- Full-length configuration is independent of historic tests and stage metadata.
create table public.exam_full_length_patterns(
 stage_id uuid primary key references public.exam_stages(id) on delete restrict,
 revision uuid not null default gen_random_uuid(),
 enabled boolean not null default false,
 duration_minutes integer not null check(duration_minutes between 1 and 360),
 total_questions integer not null check(total_questions between 1 and 300),
 total_marks numeric not null check(total_marks>0),
 blocks jsonb not null check(jsonb_typeof(blocks)='array'),
 audience_paper_id uuid references public.papers(id) on delete restrict,
 shuffle_groups boolean not null default false,
 max_attempts integer check(max_attempts between 1 and 100),
 show_solutions boolean not null default true,
 updated_by uuid references auth.users(id) on delete set null,
 updated_at timestamptz not null default now()
);
alter table public.exam_full_length_patterns enable row level security;
revoke all on public.exam_full_length_patterns from public,anon,authenticated;
grant select on public.exam_full_length_patterns to authenticated;
create policy "Full length patterns admin read" on public.exam_full_length_patterns for select to authenticated using((select public.is_mockmaster_admin()));
alter table public.tests add column if not exists full_length_pattern jsonb;
alter table public.student_responses add column if not exists display_position integer check(display_position>0);

create or replace function public.admin_save_full_length_pattern(p_stage_id uuid,p_expected_revision uuid,p_pattern jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); st public.exam_stages%rowtype; existing public.exam_full_length_patterns%rowtype; b jsonb; pa public.papers%rowtype; su public.subjects%rowtype; sid uuid; pid uuid; audience uuid; cnt integer; total integer:=0; mk numeric; neg numeric; maxmarks numeric:=0; dur integer; attempts integer; enabled boolean; shuffle boolean; solutions boolean; label text; labels text[]:='{}'; normalized jsonb:='[]'; saved public.exam_full_length_patterns%rowtype;
begin
 if actor is null or not public.is_mockmaster_admin() then raise exception 'Admin access required' using errcode='42501';end if;
 if jsonb_typeof(p_pattern) is distinct from 'object' or jsonb_typeof(p_pattern->'blocks') is distinct from 'array' or pg_column_size(p_pattern)>100000 then raise exception 'Invalid pattern';end if;
 select * into st from public.exam_stages where id=p_stage_id for share;
 if not found then raise exception 'Exam stage not found';end if;
 perform pg_advisory_xact_lock(hashtextextended('full-length-pattern:'||p_stage_id::text,0));
 select * into existing from public.exam_full_length_patterns where stage_id=p_stage_id for update;
 if (found and existing.revision is distinct from p_expected_revision) or (not found and p_expected_revision is not null) then raise exception 'Pattern changed. Reload before saving';end if;
 if jsonb_typeof(p_pattern->'enabled') is distinct from 'boolean' or jsonb_typeof(p_pattern->'shuffle_groups') is distinct from 'boolean' or jsonb_typeof(p_pattern->'show_solutions') is distinct from 'boolean' then raise exception 'Select valid pattern settings';end if;
 enabled:=(p_pattern->>'enabled')::boolean;shuffle:=(p_pattern->>'shuffle_groups')::boolean;solutions:=(p_pattern->>'show_solutions')::boolean;
 dur:=(p_pattern->>'duration_minutes')::integer;attempts:=nullif(p_pattern->>'max_attempts','')::integer;
 if dur is null or dur not between 1 and 360 or (attempts is not null and attempts not between 1 and 100) then raise exception 'Duration must be 1–360 minutes and attempt limit 1–100 or unlimited';end if;
 if jsonb_array_length(p_pattern->'blocks') not between 1 and 60 then raise exception 'Add 1–60 ordered paper or subject blocks';end if;
 for b in select value from jsonb_array_elements(p_pattern->'blocks') loop
  pid:=nullif(b->>'paper_id','')::uuid;sid:=nullif(b->>'subject_id','')::uuid;
  select * into pa from public.papers where id=pid and exam_id=st.exam_id and stage_id=st.id and is_active;
  if not found then raise exception 'Every block must belong to an active paper in the selected stage';end if;
  if sid is null then
   if audience is not null and audience<>pid then raise exception 'Only one paper can have an upload-time subject choice. Use fixed subjects for the other blocks';end if;
   if not exists(select 1 from public.subjects where paper_id=pid and exam_id=st.exam_id and is_active) then raise exception 'Paper has no available subjects';end if;
   audience:=pid;
  else
   select * into su from public.subjects where id=sid and exam_id=st.exam_id and paper_id=pid and is_active;
   if not found then raise exception 'Block subject must belong to its selected paper';end if;
  end if;
  label:=trim(coalesce(b->>'label',''));cnt:=(b->>'question_count')::integer;mk:=(b->>'marks')::numeric;neg:=(b->>'negative_marks')::numeric;
  if label='' or length(label)>120 or lower(label)=any(labels) then raise exception 'Section labels must be unique and non-empty';end if;
  if cnt is null or cnt not between 1 and 300 or mk is null or mk<=0 or mk>100 or round(mk,2)<>mk or neg is null or neg<0 or neg>mk or round(neg,2)<>neg then raise exception 'Invalid question count or marking in %',label;end if;
  labels:=array_append(labels,lower(label));total:=total+cnt;maxmarks:=maxmarks+cnt*mk;
  normalized:=normalized||jsonb_build_array(jsonb_build_object('paper_id',pid,'paper_name',pa.name,'subject_id',sid,'subject_name',case when sid is null then null else su.name end,'label',label,'question_count',cnt,'marks',mk,'negative_marks',neg));
 end loop;
 if total not between 1 and 300 then raise exception 'Full-length pattern must contain 1–300 questions';end if;
 if exists(select 1 from public.exams where id=st.exam_id and code='UGC_NET') and (audience is null or not exists(select 1 from public.papers where id=audience and code='PAPER_2')) then raise exception 'For UGC NET, use the upload-time subject choice on Paper 2 so students see their own subject';end if;
 insert into public.exam_full_length_patterns(stage_id,enabled,duration_minutes,total_questions,total_marks,blocks,audience_paper_id,shuffle_groups,max_attempts,show_solutions,updated_by)
 values(st.id,enabled,dur,total,maxmarks,normalized,audience,shuffle,attempts,solutions,actor)
 on conflict(stage_id) do update set revision=gen_random_uuid(),enabled=excluded.enabled,duration_minutes=excluded.duration_minutes,total_questions=excluded.total_questions,total_marks=excluded.total_marks,blocks=excluded.blocks,audience_paper_id=excluded.audience_paper_id,shuffle_groups=excluded.shuffle_groups,max_attempts=excluded.max_attempts,show_solutions=excluded.show_solutions,updated_by=actor,updated_at=now()
 returning * into saved;
 insert into public.admin_audit_logs(admin_id,action,entity_type,entity_id,details) values(actor,'full_length_pattern_saved','exam_stage',st.id,jsonb_build_object('revision',saved.revision,'previous_revision',existing.revision,'pattern',to_jsonb(saved)-'updated_by'));
 return to_jsonb(saved)-'updated_by';
end $$;
revoke all on function public.admin_save_full_length_pattern(uuid,uuid,jsonb) from public,anon;
grant execute on function public.admin_save_full_length_pattern(uuid,uuid,jsonb) to authenticated;

-- Seed the already-supported UGC NET pattern, without modifying existing exam or test records.
insert into public.exam_full_length_patterns(stage_id,enabled,duration_minutes,total_questions,total_marks,blocks,audience_paper_id,shuffle_groups,show_solutions)
select st.id,true,st.duration_minutes,150,300,jsonb_build_array(
 jsonb_build_object('paper_id',p1.id,'paper_name',p1.name,'subject_id',s1.id,'subject_name',s1.name,'label',p1.name,'question_count',50,'marks',2,'negative_marks',0),
 jsonb_build_object('paper_id',p2.id,'paper_name',p2.name,'subject_id',null,'subject_name',null,'label',p2.name,'question_count',100,'marks',2,'negative_marks',0)
),p2.id,false,true
from public.exam_stages st join public.exams e on e.id=st.exam_id and e.code='UGC_NET'
join public.papers p1 on p1.stage_id=st.id and p1.code='PAPER_1' and p1.is_active
join public.papers p2 on p2.stage_id=st.id and p2.code='PAPER_2' and p2.is_active
join public.subjects s1 on s1.paper_id=p1.id and s1.is_active
where st.total_questions=150 and st.duration_minutes=180 and (select count(*) from public.subjects where paper_id=p1.id and is_active)=1
on conflict(stage_id) do nothing;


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
 dynamic_full boolean:=p_config->>'destination'='full_length' and nullif(p_config->>'pattern_stage_id','') is not null; fp public.exam_full_length_patterns%rowtype; stage_name text; blocks jsonb:='[]'; blk jsonb; row_block jsonb; resolved_sid uuid; resolved_pid uuid; upto integer:=0; snap jsonb; row_section text; expected_revision uuid;
begin
 if actor is null or not public.is_mockmaster_admin() then raise exception 'Admin access required' using errcode='42501';end if;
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
 if dynamic_full then
  if not simple then raise exception 'Use the universal Questions template for dynamic full length';end if;
  stage_id:=(p_config->>'pattern_stage_id')::uuid;expected_revision:=nullif(p_config->>'pattern_revision','')::uuid;
  select e.code,st.name into exam_code,stage_name from public.exam_stages st join public.exams e on e.id=st.exam_id where st.id=stage_id and e.id=eid;
  if not found then raise exception 'Select a valid examination stage';end if;
  select f.* into fp from public.exam_full_length_patterns f where f.stage_id=(p_config->>'pattern_stage_id')::uuid and f.enabled for share;
  if not found or fp.revision is distinct from expected_revision then raise exception 'Full-length pattern unavailable or changed. Reload the pattern and validate again';end if;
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
  snap:=jsonb_build_object('stage_id',stage_id,'stage_name',stage_name,'revision',fp.revision,'duration_minutes',fp.duration_minutes,'total_questions',fp.total_questions,'total_marks',fp.total_marks,'blocks',blocks,'audience_subject_id',sid,'shuffle_groups',fp.shuffle_groups,'max_attempts',fp.max_attempts,'show_solutions',fp.show_solutions,'timing_mode','combined');
  pid:=null;
 else
 select e.code,pa.stage_id into exam_code,stage_id from public.exams e join public.papers pa on pa.exam_id=e.id join public.subjects su on su.paper_id=pa.id and su.exam_id=e.id where e.id=eid and pa.id=pid and su.id=sid and e.is_active and pa.is_active and su.is_active;
 if not found then raise exception 'Select valid exam, paper and subject';end if;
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
 if not p_apply then return jsonb_build_object('rows',report,'errors',(select count(*) from jsonb_array_elements(report) r where r->>'kind'='invalid'),'applied',false,'local_files_required',local_required,'full_length_pattern',snap);end if;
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
  values(eid,pid,sid,trim(p_config->>'title'),case when destination='live' then 'live'::public.test_mode else 'practice'::public.test_mode end,'admin','draft',duration*60,0,'[]'::jsonb,case when destination='live' then (p_config->>'starts_at')::timestamptz else null end,case when destination='live' then (p_config->>'ends_at')::timestamptz else null end,case when destination='live' then 'after_window' else 'after_submission' end,case when destination='live' then 1 when dynamic_full then fp.max_attempts else null end,false,false,case when dynamic_full then fp.show_solutions else true end,actor,case when destination='full_length' then 'full_length' else 'regular' end,yr,session_name,shift_name,snap) returning id into test_id;
  i:=0;for plan in select value from jsonb_array_elements(plans) loop
   i:=i+1;select qq.id,kk.current_version_id into qid,vid from public.questions qq join public.question_answer_keys kk on kk.question_id=qq.id where qq.question_key=plan->>'key';
   if qid is null or vid is null then raise exception 'Question save not confirmed';end if;
   insert into public.test_questions(test_id,question_id,question_version_id,section_title,position,marks,negative_marks,is_compulsory)
   values(test_id,qid,vid,plan->>'section_title',i,(plan->>'marks')::numeric,(plan->>'negative_marks')::numeric,true) returning id into tqid;
   insert into public.test_question_answer_keys(test_question_id,answer_key,evaluation_rules) select tqid,answer_key,evaluation_rules from public.question_version_answer_keys where question_version_id=vid;
   if not found then raise exception 'Answer snapshot unavailable';end if;total:=total+(plan->>'marks')::numeric;
  end loop;
  if dynamic_full and total<>fp.total_marks then raise exception 'Test marks do not match configured pattern';end if;
  update public.tests set total_marks=total where id=test_id;
  -- Reuse existing draft publish guard and live-question reservation.
  insert into public.admin_audit_logs(admin_id,action,entity_type,entity_id,details) values(actor,'test_excel_draft_created','test',test_id,jsonb_build_object('question_count',n,'new_question_ids',to_jsonb(new_ids),'unified',true,'destination',destination));
 end if;
 result:=jsonb_build_object('applied',true,'rows',report,'test_id',test_id,'question_count',n,'new_questions',cardinality(new_ids),'reused_questions',n-cardinality(new_ids));
 insert into public.admin_audit_logs(admin_id,action,entity_type,entity_id,details) values(actor,'unified_question_upload','question_upload',req,jsonb_build_object('signature',sig,'result',result,'destination',destination));
 return result;
end $function$
;

-- Validate saved snapshot, not the current mutable pattern.
create or replace function public.full_length_snapshot_ready(p_test_id uuid)
returns boolean language sql stable security invoker set search_path='' as $$
 select coalesce((
  select t.mode='practice' and t.creation_type='admin' and t.test_category='full_length'
   and t.duration_seconds between 60 and 21600
   and (select count(*) from public.test_questions tq where tq.test_id=t.id)=coalesce((t.full_length_pattern->>'total_questions')::integer,150)
   and (select count(distinct position) from public.test_questions tq where tq.test_id=t.id)=coalesce((t.full_length_pattern->>'total_questions')::integer,150)
   and (select coalesce(sum(marks),0) from public.test_questions tq where tq.test_id=t.id)=t.total_marks
   and not exists(select 1 from public.test_questions tq where tq.test_id=t.id and not exists(select 1 from public.test_question_answer_keys ak where ak.test_question_id=tq.id))
   and (t.full_length_pattern is null or (
    t.duration_seconds=(t.full_length_pattern->>'duration_minutes')::integer*60
    and t.total_marks=(t.full_length_pattern->>'total_marks')::numeric
    and t.max_attempts is not distinct from (t.full_length_pattern->>'max_attempts')::integer
    and t.show_solutions=(t.full_length_pattern->>'show_solutions')::boolean
    and t.subject_id is not distinct from (t.full_length_pattern->>'audience_subject_id')::uuid
    and not exists(select 1 from public.test_questions tq join public.questions qu on qu.id=tq.question_id where tq.test_id=t.id and not exists(select 1 from jsonb_array_elements(t.full_length_pattern->'blocks') b where tq.position between (b->>'from')::integer and (b->>'to')::integer and qu.exam_id=t.exam_id and qu.paper_id=(b->>'paper_id')::uuid and qu.subject_id=(b->>'subject_id')::uuid and tq.section_title=b->>'label' and tq.marks=(b->>'marks')::numeric and tq.negative_marks=(b->>'negative_marks')::numeric))
   ))
  from public.tests t where t.id=p_test_id
 ),false)
$$;
revoke all on function public.full_length_snapshot_ready(uuid) from public,anon,authenticated;

create or replace function public.student_list_full_length_tests()
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare actor uuid:=auth.uid();result jsonb;
begin
 if actor is null then raise exception 'Authentication required' using errcode='28000';end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',t.id,'title',t.title,'description',t.description,'exam_id',e.id,'exam_name',e.name,'subject_name',su.name,'stage_name',coalesce(t.full_length_pattern->>'stage_name','Full-length'),'question_count',coalesce((t.full_length_pattern->>'total_questions')::integer,150),'duration_seconds',t.duration_seconds,'total_marks',t.total_marks,'max_attempts',t.max_attempts,'show_solutions',t.show_solutions,'attempts',coalesce(a.n,0),'previous_score',a.score,'previous_max_score',a.max_score,'has_active_attempt',coalesce(a.active,false)) order by t.published_at desc,t.id),'[]'::jsonb) into result
 from public.tests t join public.exams e on e.id=t.exam_id and e.is_active and e.engine_ready
 left join public.subjects su on su.id=t.subject_id
 left join lateral(select count(*) n,bool_or(aa.status='in_progress' and (aa.timer_started_at is null or aa.expires_at>now())) active,(array_agg(aa.score order by aa.submitted_at desc nulls last) filter(where aa.status in ('submitted','auto_submitted')))[1] score,(array_agg(aa.max_score order by aa.submitted_at desc nulls last) filter(where aa.status in ('submitted','auto_submitted')))[1] max_score from public.test_attempts aa where aa.test_id=t.id and aa.student_id=actor) a on true
 where t.status='published' and t.mode='practice' and t.creation_type='admin' and t.test_category='full_length'
 and exists(select 1 from public.student_exam_preferences ep where ep.student_id=actor and ep.exam_id=t.exam_id and (t.subject_id is null or ep.selected_subject_id=t.subject_id))
 and public.full_length_snapshot_ready(t.id);
 return result;
end $$;
revoke all on function public.student_list_full_length_tests() from public,anon;
grant execute on function public.student_list_full_length_tests() to authenticated;

create or replace function public.student_start_full_length_test(p_test_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid();t public.tests%rowtype;aid uuid;attempt_no integer;n integer;shuffle boolean;
begin
 if actor is null then raise exception 'Authentication required' using errcode='28000';end if;
 select tt.* into t from public.tests tt join public.exams e on e.id=tt.exam_id and e.is_active and e.engine_ready where tt.id=p_test_id and tt.test_category='full_length' and tt.status='published' and tt.mode='practice' and tt.creation_type='admin' for share of tt;
 if not found or not exists(select 1 from public.student_exam_preferences ep where ep.student_id=actor and ep.exam_id=t.exam_id and (t.subject_id is null or ep.selected_subject_id=t.subject_id)) then raise exception 'Published mock unavailable for your examination profile';end if;
 if not public.full_length_snapshot_ready(t.id) then raise exception 'This mock is not ready';end if;
 perform pg_advisory_xact_lock(hashtextextended(actor::text||':full-length:'||t.id::text,0));
 n:=coalesce((t.full_length_pattern->>'total_questions')::integer,150);
 select id into aid from public.test_attempts where test_id=t.id and student_id=actor and status='in_progress' and (timer_started_at is null or expires_at>now()) order by attempt_number desc limit 1;
 if found then return jsonb_build_object('test_id',t.id,'attempt_id',aid,'duration_seconds',t.duration_seconds,'question_count',n);end if;
 select coalesce(max(attempt_number),0)+1 into attempt_no from public.test_attempts where test_id=t.id and student_id=actor;
 if t.max_attempts is not null and attempt_no>t.max_attempts then raise exception 'Attempt limit reached';end if;
 insert into public.test_attempts(test_id,student_id,attempt_number,status,expires_at,max_score)
 values(t.id,actor,attempt_no,'in_progress',now()+make_interval(secs=>t.duration_seconds),t.total_marks) returning id into aid;
 shuffle:=coalesce((t.full_length_pattern->>'shuffle_groups')::boolean,false);
 if shuffle then
  insert into public.student_responses(attempt_id,test_question_id,display_position)
  with items as (
   select tq.id,tq.position,tq.section_title,coalesce(q.stimulus_group_id,'single:'||q.id::text) group_key,coalesce(q.stimulus_group_order,1) group_order,
    min(tq.position) over(partition by tq.section_title) section_order
   from public.test_questions tq join public.questions q on q.id=tq.question_id where tq.test_id=t.id
  ), groups as materialized (
   select section_title,section_order,group_key,random() shuffle_order from items group by section_title,section_order,group_key
  )
  select aid,i.id,row_number() over(order by i.section_order,g.shuffle_order,i.group_order,i.position)::integer
  from items i join groups g on g.section_title=i.section_title and g.group_key=i.group_key;
 else
  insert into public.student_responses(attempt_id,test_question_id,display_position) select aid,id,position from public.test_questions where test_id=t.id order by position;
 end if;
 return jsonb_build_object('test_id',t.id,'attempt_id',aid,'duration_seconds',t.duration_seconds,'question_count',n);
end $$;
revoke all on function public.student_start_full_length_test(uuid) from public,anon;
grant execute on function public.student_start_full_length_test(uuid) to authenticated;

CREATE OR REPLACE FUNCTION public.admin_publish_test(p_test_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_test public.tests%rowtype;v_count integer;v_admin uuid:=auth.uid();v_import jsonb;
begin
 if v_admin is null or not public.is_mockmaster_admin() then raise exception 'Admin access required' using errcode='42501';end if;
 select * into v_test from public.tests where id=p_test_id for update;
 if not found then raise exception 'Test not found';end if;
 if v_test.status<>'draft' then raise exception 'Only draft tests can be published';end if;
 select count(*) into v_count from public.test_questions where test_id=p_test_id;
 if v_count<1 then raise exception 'Add at least one question before publishing';end if;
 if v_test.full_length_pattern is not null and not public.full_length_snapshot_ready(p_test_id) then raise exception 'Full-length draft does not match its saved pattern snapshot';end if;
 if v_test.mode='live' and (v_test.starts_at is null or v_test.ends_at is null or v_test.ends_at<=v_test.starts_at) then raise exception 'Live tests require a valid start and end date/time';end if;
 select details into v_import from public.admin_audit_logs where entity_id=p_test_id and entity_type='test' and action='test_excel_draft_created' order by id desc limit 1;
 if found then
  perform 1 from public.questions q join public.test_questions tq on tq.question_id=q.id where tq.test_id=p_test_id order by q.id for share of q;
  if exists(select 1 from public.test_questions tq join public.questions q on q.id=tq.question_id left join public.question_answer_keys k on k.question_id=q.id where tq.test_id=p_test_id and (k.current_version_id is distinct from tq.question_version_id or q.status='archived' or (q.status<>'approved' and not coalesce(v_import->'new_question_ids' @> jsonb_build_array(q.id),false)))) then raise exception 'A question was changed or withdrawn after saving. Create a fresh draft with the current versions.';end if;
  if v_test.mode='live' and v_test.ends_at<=now() then raise exception 'Live test window has already ended';end if;
  if v_test.mode='live' and exists(select 1 from public.test_questions tq join public.questions q on q.id=tq.question_id where tq.test_id=p_test_id and q.status='approved' and coalesce(v_import->'new_question_ids' @> jsonb_build_array(q.id),false)) then raise exception 'New live-test questions must stay draft or in review until the live window ends';end if;
 end if;
 update public.tests set status='published',published_at=now() where id=p_test_id;
 insert into public.admin_audit_logs(admin_id,action,entity_type,entity_id,details) values(v_admin,'test_published','test',p_test_id,jsonb_build_object('question_count',v_count));
end $function$
;

CREATE OR REPLACE FUNCTION public.student_get_attempt_questions(p_attempt_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_student uuid:=auth.uid(); v_attempt public.test_attempts%rowtype; v_test public.tests%rowtype; v_items jsonb;
begin
  if v_student is null then raise exception 'Authentication required' using errcode='28000'; end if;
  select * into v_attempt from public.test_attempts where id=p_attempt_id and student_id=v_student;
  if not found then raise exception 'Attempt not found'; end if;
  if v_attempt.status<>'in_progress' then raise exception 'Attempt is not active'; end if;
  if v_attempt.timer_started_at is not null and v_attempt.expires_at is not null and v_attempt.expires_at<=now() then raise exception 'Attempt time has expired'; end if;
  select * into v_test from public.tests where id=v_attempt.test_id;
  if v_test.mode='live' and (v_test.status<>'published' or (v_test.starts_at is not null and v_test.starts_at>now()) or (v_test.ends_at is not null and v_test.ends_at<=now())) then raise exception 'This live test is outside its scheduled window'; end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'id',tq.id,'question_id',tq.question_id,'question_type',qv.question_type,'prompt',qv.prompt,'stimulus',qv.stimulus,
    'stimulus_group_id',q.stimulus_group_id,'stimulus_group_order',q.stimulus_group_order,
    'options',qv.options,'marks',tq.marks,'negative_marks',tq.negative_marks,'response',sr.response,'is_marked_for_review',sr.is_marked_for_review
  ) order by coalesce(sr.display_position,tq.position)),'[]'::jsonb) into v_items
  from public.test_questions tq join public.question_versions qv on qv.id=tq.question_version_id
  join public.questions q on q.id=tq.question_id
  join public.student_responses sr on sr.test_question_id=tq.id and sr.attempt_id=v_attempt.id
  where tq.test_id=v_attempt.test_id;
  return jsonb_build_object('attempt_id',v_attempt.id,'status',v_attempt.status,'timer_started_at',v_attempt.timer_started_at,'expires_at',v_attempt.expires_at,'questions',v_items);
end;
$function$
;

CREATE OR REPLACE FUNCTION public.student_get_attempt_result(p_attempt_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_student uuid := auth.uid();
  v_attempt public.test_attempts%rowtype;
  v_test public.tests%rowtype;
  v_root_test uuid;
  v_questions jsonb;
  v_history jsonb;
  v_solutions boolean;
begin
  if v_student is null then
    raise exception 'Authentication required' using errcode='28000';
  end if;

  select * into v_attempt
  from public.test_attempts
  where id = p_attempt_id and student_id = v_student;

  if not found then raise exception 'Attempt not found'; end if;
  if v_attempt.status not in ('submitted','auto_submitted') then
    raise exception 'Result is not available until submission';
  end if;

  select * into v_test from public.tests where id = v_attempt.test_id;
  if v_test.mode='live' and (v_attempt.result_published_at is null or v_attempt.result_published_at>now() or v_test.result_visibility='after_window' and (v_test.ends_at is null or v_test.ends_at>now())) then
    raise exception 'Result awaited — your result will appear once released';
  end if;
  -- Do not expose answer keys or explanations for restricted solutions.
  v_solutions := coalesce(v_test.show_solutions,false) and
    (v_test.mode = 'practice' or v_test.result_visibility in ('immediate','after_submission')
      or (v_test.result_visibility = 'after_window' and v_test.ends_at is not null and v_test.ends_at <= now()));
  v_root_test := coalesce(v_test.source_reattempt_test_id, v_test.source_live_test_id, v_test.id);

  select coalesce(jsonb_agg(jsonb_build_object(
    'question_id', tq.id,
    'position', coalesce(sr.display_position,tq.position),
    'question_type', qv.question_type,
    'prompt', qv.prompt,
    'stimulus', qv.stimulus,
    'options', qv.options,
    'explanation', case when v_solutions then qv.explanation else null end,
    'response', sr.response,
    'is_correct', case when v_solutions then sr.is_correct else null end,
    'awarded_marks', case when v_solutions then sr.awarded_marks else null end,
    'marks', tq.marks,
    'negative_marks', tq.negative_marks,
    'answer_key', case when v_solutions then ak.answer_key else null end
  ) order by coalesce(sr.display_position,tq.position)), '[]'::jsonb)
  into v_questions
  from public.student_responses sr
  join public.test_questions tq on tq.id = sr.test_question_id
  join public.question_versions qv on qv.id = tq.question_version_id
  join public.test_question_answer_keys ak on ak.test_question_id = tq.id
  where sr.attempt_id = p_attempt_id;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', a.id,
    'attempt_number', a.attempt_number,
    'status', a.status,
    'score', a.score,
    'max_score', a.max_score,
    'accuracy', a.accuracy,
    'correct_count', a.correct_count,
    'incorrect_count', a.incorrect_count,
    'unanswered_count', a.unanswered_count,
    'time_taken_seconds', a.time_taken_seconds,
    'started_at', a.started_at,
    'submitted_at', a.submitted_at
  ) order by a.attempt_number), '[]'::jsonb)
  into v_history
  from public.test_attempts a
  join public.tests history_test on history_test.id = a.test_id
  where a.student_id = v_student
    and a.status in ('submitted','auto_submitted')
    and (
      history_test.id = v_root_test
      or history_test.source_reattempt_test_id = v_root_test
      or history_test.source_live_test_id = v_root_test
    );

  return jsonb_build_object(
    'attempt', jsonb_build_object(
      'id', v_attempt.id,
      'test_id', v_attempt.test_id,
      'attempt_number', v_attempt.attempt_number,
      'status', v_attempt.status,
      'score', v_attempt.score,
      'max_score', v_attempt.max_score,
      'accuracy', v_attempt.accuracy,
      'correct_count', v_attempt.correct_count,
      'incorrect_count', v_attempt.incorrect_count,
      'unanswered_count', v_attempt.unanswered_count,
      'questions_attempted', v_attempt.questions_attempted,
      'time_taken_seconds', v_attempt.time_taken_seconds,
      'submitted_at', v_attempt.submitted_at
    ),
    'test', jsonb_build_object(
      'id', v_test.id,
      'title', v_test.title,
      'mode', v_test.mode,
      'show_solutions', v_solutions,
      'source_live_test_id', v_test.source_live_test_id
    ),
    'questions', v_questions,
    'history', v_history
  );
end;
$function$
;

CREATE OR REPLACE FUNCTION public.student_get_attempt_diagnostics(p_attempt_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
 a public.test_attempts%rowtype;
 t public.tests%rowtype;
 timer_start timestamptz;
 elapsed numeric;
 allowed numeric;
 origin_ms bigint;
 finish_ms bigint;
 meta jsonb;
 segments jsonb;
begin
 if auth.uid() is null then raise exception 'Authentication required'; end if;
 select * into a from public.test_attempts where id=p_attempt_id and student_id=auth.uid() and status in ('submitted','auto_submitted');
 if not found then raise exception 'Completed attempt not found'; end if;
 select * into t from public.tests where id=a.test_id;
 timer_start:=nullif(to_jsonb(a)->>'timer_started_at','')::timestamptz;
 if timer_start is not null and a.submitted_at is not null and a.expires_at is not null and a.expires_at>=timer_start then
   allowed:=extract(epoch from a.expires_at-timer_start);
   elapsed:=greatest(0,extract(epoch from least(a.submitted_at,a.expires_at)-timer_start));
 else
   allowed:=t.duration_seconds;
   elapsed:=a.time_taken_seconds;
 end if;
 origin_ms:=floor(extract(epoch from coalesce(timer_start,a.started_at))*1000)::bigint;
 finish_ms:=floor(extract(epoch from least(a.submitted_at,coalesce(a.expires_at,a.submitted_at)))*1000)::bigint;
 select coalesce(jsonb_agg(jsonb_build_object('question_id',tq.id,'bank_question_id',q.id,'unit_id',q.unit_id,'unit',u.name,'topic_id',q.topic_id,'topic',tp.name,'paper',p.name,'difficulty',q.difficulty) order by coalesce(sr.display_position,tq.position)),'[]'::jsonb)
 into meta from public.student_responses sr
 join public.test_questions tq on tq.id=sr.test_question_id and tq.test_id=a.test_id
 join public.questions q on q.id=tq.question_id
 left join public.units u on u.id=q.unit_id
 left join public.topics tp on tp.id=q.topic_id
 left join public.papers p on p.id=q.paper_id
 where sr.attempt_id=a.id;
 select coalesce(jsonb_agg(jsonb_build_object('question_id',s.test_question_id,'start_ms',greatest(0,s.started_ms-origin_ms),'end_ms',least(s.ended_ms,finish_ms)-origin_ms) order by s.started_ms),'[]'::jsonb)
 into segments from public.attempt_question_time_segments s
 where s.attempt_id=a.id and s.started_ms<finish_ms and s.ended_ms>origin_ms;
 return jsonb_build_object('duration_seconds',allowed,'elapsed_seconds',elapsed,'metadata',meta,'segments',segments);
end;
$function$
;
