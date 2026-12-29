create or replace function public.admin_question_studio_save(p_mode text,p_context jsonb,p_rows jsonb,p_apply boolean default false)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 item jsonb; patch jsonb; q public.questions%rowtype; v public.question_versions%rowtype; k public.question_answer_keys%rowtype;
 eid uuid; pid uuid; sid uuid; uid uuid; tid uuid; new_id uuid; new_vid uuid; actor uuid:=auth.uid();
 stem text; opt jsonb; prompt jsonb; stim jsonb; exp jsonb; ans jsonb; letter text; dif text; src text; yr integer; marks numeric; neg numeric;
 f text; val text; rowkey text; seen text[]:='{}'; seen_stems text[]:='{}'; normalized_stem text; n integer:=0; report jsonb:='[]'; changed boolean; changes text[]; state text; i integer; option_id text; old_text text; candidate uuid; format_name text; composed text;
begin
 if actor is null or not public.is_mockmaster_admin() then raise exception 'Admin access required' using errcode='42501';end if;
 if p_mode is null or p_apply is null or p_mode not in ('add','update') or jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows) not between 1 and 100 then raise exception 'Choose Add or Update and 1–100 rows';end if;
 if pg_column_size(p_rows)>2000000 then raise exception 'Workbook batch too large';end if;
 for item in select value from jsonb_array_elements(p_rows) loop
 n:=n+1; rowkey:=trim(coalesce(item->>'question_key','')); changes:='{}';
 begin
  if jsonb_typeof(item) is distinct from 'object' then raise exception 'Invalid row';end if;
  if rowkey='' or length(rowkey)>240 then raise exception 'Question key missing or too long';end if;
  if rowkey=any(seen) then raise exception 'Duplicate question key in this batch';end if; seen:=array_append(seen,rowkey);
  patch:=coalesce(item->'patch','{}'::jsonb);
  if jsonb_typeof(patch) is distinct from 'object' then raise exception 'Invalid row fields';end if;
  if exists(select 1 from jsonb_object_keys(patch) as fields(field_name) where field_name not in ('question','option_a','option_b','option_c','option_d','correct_answer','explanation','stimulus','difficulty','source_label','source_year','marks','negative_marks','unit','topic','question_format','list_i','list_ii','assertion','reason','statements')) then raise exception 'Unsupported update field';end if;
  if exists(select 1 from jsonb_each(patch) e where jsonb_typeof(e.value) not in ('string','number','null')) then raise exception 'Invalid cell type';end if;
  -- Null and blank values are intentionally not changes.
  select coalesce(jsonb_object_agg(e.key,e.value),'{}'::jsonb) into patch from jsonb_each(patch) e where e.value<>'null'::jsonb and trim(e.value#>>'{}')<>'';
  if p_mode='update' then
    select * into q from public.questions where question_key=rowkey for update;
    if not found then raise exception 'Question key not found';end if;
    if q.status='archived' then raise exception 'Restore archived question to draft before editing';end if;
    if q.question_type<>'single_choice' then raise exception 'Only four-option single choice questions supported';end if;
    select * into k from public.question_answer_keys where question_id=q.id;
    if not found then raise exception 'Current answer key unavailable';end if;
    select * into v from public.question_versions where id=k.current_version_id and question_id=q.id;
    if not found then raise exception 'Current question version unavailable';end if;
    if item->>'version_id' is distinct from v.id::text or (item->>'updated_at')::timestamptz is distinct from q.updated_at then raise exception 'Question changed since export; refresh and export again';end if;
    if (select max(version_number) from public.question_versions where question_id=q.id)<>v.version_number then raise exception 'Current version pointer requires review';end if;
    eid:=q.exam_id;pid:=q.paper_id;sid:=q.subject_id;uid:=q.unit_id;tid:=q.topic_id;
    prompt:=v.prompt;opt:=v.options;stim:=v.stimulus;exp:=v.explanation;ans:=k.answer_key;dif:=q.difficulty::text;src:=q.source_label;yr:=q.source_year;marks:=v.default_marks;neg:=v.default_negative_marks;
    if jsonb_typeof(prompt->'stem') is distinct from 'object' or jsonb_typeof(opt) is distinct from 'array' or jsonb_array_length(opt)<>4 or (select array_agg(o->>'id' order by o->>'id') from jsonb_array_elements(opt) o) is distinct from array['A','B','C','D'] then raise exception 'Unsupported question structure';end if;
  else
    if exists(select 1 from public.questions where question_key=rowkey) then raise exception 'Question key already exists; use Update';end if;
    eid:=(p_context->>'exam_id')::uuid;pid:=(p_context->>'paper_id')::uuid;sid:=(p_context->>'subject_id')::uuid;uid:=nullif(p_context->>'unit_id','')::uuid;tid:=nullif(p_context->>'topic_id','')::uuid;
    if not exists(select 1 from public.subjects su join public.papers pa on pa.id=su.paper_id join public.exams ex on ex.id=pa.exam_id where su.id=sid and su.paper_id=pid and su.exam_id=eid and pa.exam_id=eid and su.is_active and pa.is_active and ex.is_active) then raise exception 'Select a valid exam, paper and subject';end if;
    prompt:='{"stem":{"text":"","html":null},"instructions":"single_mcq","assets":[]}'::jsonb;opt:='[{"id":"A","text":""},{"id":"B","text":""},{"id":"C","text":""},{"id":"D","text":""}]'::jsonb;stim:=null;exp:=null;ans:='{}';dif:='moderate';src:=null;yr:=null;marks:=2;neg:=0;
  end if;
  -- Advanced formats remain four-option MCQs in the student engine.
  format_name:=coalesce(nullif(prompt->>'studio_format',''),nullif(prompt->>'instructions',''),'single_mcq');
  if format_name='single_choice' then format_name:='single_mcq';end if;
  if patch?'question_format' then
    val:=lower(trim(patch->>'question_format'));if val='single_choice' then val:='single_mcq';end if;
    if val not in ('single_mcq','matching','assertion_reason','multiple_statement','chronology','passage','data_interpretation','case_study','numerical') then raise exception 'Unsupported question format';end if;
    if p_mode='update' and val is distinct from format_name then raise exception 'Format conversion is not supported. Edit the complete question text instead';end if;
    format_name:=val;
  end if;
  if p_mode='add' then
    composed:=trim(coalesce(patch->>'question',''));
    if composed='' then raise exception 'Question or question instruction required';end if;
    if format_name='matching' then
      if not (patch?'list_i' and patch?'list_ii') then raise exception 'Matching requires List I and List II';end if;
      composed:=composed||chr(10)||chr(10)||'List I:'||chr(10)||(patch->>'list_i')||chr(10)||chr(10)||'List II:'||chr(10)||(patch->>'list_ii');
    elsif format_name='assertion_reason' then
      if not (patch?'assertion' and patch?'reason') then raise exception 'Assertion and Reason are required';end if;
      composed:=composed||chr(10)||chr(10)||'Assertion (A): '||(patch->>'assertion')||chr(10)||'Reason (R): '||(patch->>'reason');
    elsif format_name in ('multiple_statement','chronology') then
      if not patch?'statements' then raise exception 'Enter the statements or items in the supplied order';end if;
      composed:=composed||chr(10)||chr(10)||(patch->>'statements');
    end if;
    if format_name in ('passage','data_interpretation','case_study') and not patch?'stimulus' then raise exception 'Enter shared passage or data text; image-only sets use the legacy workflow';end if;
    if (format_name<>'matching' and (patch?'list_i' or patch?'list_ii')) or (format_name<>'assertion_reason' and (patch?'assertion' or patch?'reason')) or (format_name not in ('multiple_statement','chronology') and patch?'statements') then raise exception 'Structured fields do not match the selected question format';end if;
    patch:=jsonb_set(patch,'{question}',to_jsonb(composed),true);
    prompt:=jsonb_set(jsonb_set(prompt,'{instructions}',to_jsonb(format_name),true),'{studio_format}',to_jsonb(format_name),true);
  elsif patch?'list_i' or patch?'list_ii' or patch?'assertion' or patch?'reason' or patch?'statements' then
    raise exception 'Existing questions use their complete question text; leave separate authoring columns blank';
  end if;
  if patch?'unit' then
    val:=trim(patch->>'unit');select case when count(*)=1 then (array_agg(id))[1] else null end into candidate from public.units where subject_id=sid and is_active and (lower(name)=lower(val) or unit_number::text=val);
    if candidate is null then raise exception 'Unit name/number missing or ambiguous in selected subject';end if;
    if candidate is distinct from uid then uid:=candidate;tid:=null;end if;
  end if;
  if patch?'topic' then
    select case when count(*)=1 then (array_agg(id))[1] else null end into candidate from public.topics where unit_id=uid and is_active and lower(name)=lower(trim(patch->>'topic'));
    if candidate is null then raise exception 'Topic not found or ambiguous in unit';end if;tid:=candidate;
  end if;
  if uid is not null and not exists(select 1 from public.units where id=uid and subject_id=sid) then raise exception 'Unit does not belong to subject';end if;
  if tid is not null and not exists(select 1 from public.topics where id=tid and unit_id=uid) then raise exception 'Topic does not belong to unit';end if;
  if patch?'question' and patch->>'question' is distinct from prompt#>>'{stem,text}' then
   if nullif(prompt#>>'{stem,html}','') is not null then raise exception 'Rich-text question requires a dedicated editor';end if;
   prompt:=jsonb_set(prompt,'{stem,text}',to_jsonb(patch->>'question'),true);changes:=array_append(changes,'question');
  end if;
  -- Use option IDs, not array order, so existing shuffled ordering is preserved.
  for i in 0..jsonb_array_length(opt)-1 loop
    option_id:=opt->i->>'id';f:='option_'||lower(option_id);
    if patch?f and patch->>f is distinct from opt->i->>'text' then
      if nullif(opt->i->>'html','') is not null then raise exception 'Rich-text option requires a dedicated editor';end if;
      opt:=jsonb_set(opt,array[i::text,'text'],to_jsonb(patch->>f),true);changes:=array_append(changes,f);
    end if;
  end loop;
  if patch?'correct_answer' then letter:=upper(trim(patch->>'correct_answer')); if letter not in ('A','B','C','D') then raise exception 'Correct answer must be A, B, C or D';end if;ans:=jsonb_set(ans,'{correct_option_id}',to_jsonb(letter),true);end if;
  if patch?'explanation' and patch->>'explanation' is distinct from exp->>'text' then
    if exp is not null and jsonb_typeof(exp) not in ('object','null') then raise exception 'Unsupported explanation structure';end if;
    if nullif(exp->>'html','') is not null then raise exception 'Rich-text explanation requires a dedicated editor';end if;
    exp:=jsonb_set(case when jsonb_typeof(exp)='object' then exp else '{}'::jsonb end,'{text}',to_jsonb(patch->>'explanation'),true);
  end if;
  if patch?'stimulus' and patch->>'stimulus' is distinct from stim->>'text' then
    if stim is not null and jsonb_typeof(stim) not in ('object','null') then raise exception 'Unsupported stimulus structure';end if;
    if nullif(stim->>'html','') is not null then raise exception 'Rich-text stimulus requires a dedicated editor';end if;
    stim:=jsonb_set(case when jsonb_typeof(stim)='object' then stim else '{}'::jsonb end,'{text}',to_jsonb(patch->>'stimulus'),true);
  end if;
  if patch?'difficulty' then dif:=lower(trim(patch->>'difficulty'));end if;
  if dif is not null and dif not in ('easy','moderate','hard') then raise exception 'Difficulty must be easy, moderate or hard';end if;
  if patch?'source_label' then src:=patch->>'source_label';end if;
  if patch?'source_year' then yr:=(patch->>'source_year')::integer;if yr not between 1900 and 2100 then raise exception 'Invalid source year';end if;end if;
  if patch?'marks' then marks:=(patch->>'marks')::numeric;end if;
  if patch?'negative_marks' then neg:=(patch->>'negative_marks')::numeric;end if;
  if marks is null or neg is null or marks<=0 or marks>100 or neg<0 or neg>marks then raise exception 'Invalid marks or negative marks';end if;
  stem:=trim(coalesce(prompt#>>'{stem,text}',''));
  if stem='' or length(stem)>50000 or exists(select 1 from jsonb_array_elements(opt) o where trim(coalesce(o->>'text',''))='' and coalesce(jsonb_array_length(case when jsonb_typeof(o->'assets')='array' then o->'assets' else '[]'::jsonb end),0)=0) or coalesce(ans->>'correct_option_id','') not in ('A','B','C','D') then raise exception 'Question, four options and valid answer required';end if;
  if p_mode='add' then
    normalized_stem:=sid::text||'|'||lower(regexp_replace(stem,'\s+',' ','g'));
    if normalized_stem=any(seen_stems) then raise exception 'Duplicate question text in this workbook';end if;
    seen_stems:=array_append(seen_stems,normalized_stem);
    if coalesce(p_context->>'source_type','admin_created') not in ('admin_created','previous_year','imported','other') then raise exception 'Invalid source type';end if;
    if p_context->>'source_type'='previous_year' and yr is null then raise exception 'Previous-year question requires source year';end if;
    -- Serialize Studio additions for a subject and reject identical normalized question text.
    if p_apply then perform pg_advisory_xact_lock(hashtextextended(sid::text,0));end if;
    if exists(select 1 from public.questions other join public.question_answer_keys ok on ok.question_id=other.id join public.question_versions ov on ov.id=ok.current_version_id where other.subject_id=sid and lower(regexp_replace(trim(coalesce(ov.prompt#>>'{stem,text}','')),'\s+',' ','g'))=lower(regexp_replace(stem,'\s+',' ','g')) ) then raise exception 'Matching question text already exists in this subject';end if;
    if p_apply then
      new_id:=public.admin_create_question(jsonb_build_object('exam_id',eid,'paper_id',pid,'subject_id',sid,'unit_id',uid,'topic_id',tid,'question_key',rowkey,'question_type','single_choice','difficulty',dif,'source_label',src,'source_year',yr,'source_type',coalesce(p_context->>'source_type','admin_created')),jsonb_build_object('prompt',prompt,'options',opt,'stimulus',stim,'explanation',exp,'default_marks',marks,'default_negative_marks',neg),ans);
      insert into public.admin_audit_logs(admin_id,action,entity_type,entity_id,details) values(actor,'studio_question_added','question',new_id,jsonb_build_object('question_key',rowkey));
    end if;state:='new';
  else
    if ans is distinct from k.answer_key then changes:=array_append(changes,'correct_answer');end if;
    if exp is distinct from v.explanation then changes:=array_append(changes,'explanation');end if;
    if stim is distinct from v.stimulus then changes:=array_append(changes,'stimulus');end if;
    if dif is distinct from q.difficulty::text then changes:=array_append(changes,'difficulty');end if;
    if src is distinct from q.source_label then changes:=array_append(changes,'source_label');end if;
    if yr is distinct from q.source_year then changes:=array_append(changes,'source_year');end if;
    if uid is distinct from q.unit_id then changes:=array_append(changes,'unit');end if;
    if tid is distinct from q.topic_id then changes:=array_append(changes,'topic');end if;
    if marks is distinct from v.default_marks then changes:=array_append(changes,'marks');end if;
    if neg is distinct from v.default_negative_marks then changes:=array_append(changes,'negative_marks');end if;
    changed:=cardinality(changes)>0;state:=case when changed then 'updated' else 'unchanged' end;
    if changed and p_apply then
      insert into public.question_versions(question_id,version_number,question_type,prompt,options,stimulus,media,explanation,default_marks,default_negative_marks,evaluation_rules,created_by) values(q.id,v.version_number+1,q.question_type,prompt,opt,stim,v.media,exp,marks,neg,v.evaluation_rules,actor) returning id into new_vid;
      insert into public.question_version_answer_keys(question_version_id,answer_key,evaluation_rules) values(new_vid,ans,k.evaluation_rules);
      update public.question_answer_keys set current_version_id=new_vid,answer_key=ans,updated_by=actor,updated_at=now() where question_id=q.id;
      update public.questions set unit_id=uid,topic_id=tid,difficulty=dif::public.difficulty_level,source_label=src,source_year=yr,status=case when status='approved' then 'in_review'::public.question_status else status end,updated_by=actor where id=q.id;
      insert into public.admin_audit_logs(admin_id,action,entity_type,entity_id,details) values(actor,'studio_question_version_created','question',q.id,jsonb_build_object('previous_version',v.id,'new_version',new_vid,'changed_fields',changes,'question_key',rowkey));
    end if;
  end if;
  report:=report||jsonb_build_array(jsonb_build_object('row',n,'question_key',rowkey,'status',state,'changes',changes));
 exception when others then
  if p_apply then raise exception 'Row %: %',n,SQLERRM;end if;
  report:=report||jsonb_build_array(jsonb_build_object('row',n,'question_key',rowkey,'status','invalid','message',SQLERRM));
 end;
 end loop;
 return jsonb_build_object('applied',p_apply,'rows',report,'errors',(select count(*) from jsonb_array_elements(report) r where r->>'status'='invalid'));
end $$;
revoke all on function public.admin_question_studio_save(text,jsonb,jsonb,boolean) from public,anon;
grant execute on function public.admin_question_studio_save(text,jsonb,jsonb,boolean) to authenticated;
