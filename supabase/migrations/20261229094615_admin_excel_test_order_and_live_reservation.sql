
create or replace function public.admin_test_excel_workbook(p_test jsonb,p_rows jsonb,p_selected jsonb default '[]'::jsonb,p_apply boolean default false)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 actor uuid:=auth.uid(); eid uuid; pid uuid; sid uuid; subject_scope uuid; row_item jsonb; patch jsonb; keytext text; normalized text;
 q public.questions%rowtype; v public.question_versions%rowtype; k public.question_answer_keys%rowtype; found_count integer; match_id uuid;
 idx integer:=0; result jsonb:='[]'; selected_rows jsonb:='[]'; manual_rows jsonb:='[]'; validation jsonb; action_name text; seen_keys text[]:='{}'; seen_stems text[]:='{}'; seen_ids uuid[]:='{}';
 qid uuid; vid uuid; test_id uuid; tqid uuid; marks numeric; neg numeric; total numeric:=0; pos integer:=0; duration integer; testmode public.test_mode; item jsonb;
 new_ids uuid[]:='{}'; source_type text; field text; letter text; actual text;
begin
 if actor is null or not public.is_mockmaster_admin() then raise exception 'Admin access required' using errcode='42501';end if;
 if p_apply is null or jsonb_typeof(p_test) is distinct from 'object' or jsonb_typeof(p_rows) is distinct from 'array' or jsonb_typeof(p_selected) is distinct from 'array' then raise exception 'Invalid test workbook';end if;
 if jsonb_array_length(p_rows) not between 1 and 300 or jsonb_array_length(p_rows)+jsonb_array_length(p_selected)>300 or pg_column_size(p_rows)>4000000 then raise exception 'Choose 1–300 total questions; workbook data must be under 4 MB';end if;
 eid:=(p_test->>'exam_id')::uuid;pid:=(p_test->>'paper_id')::uuid;sid:=(p_test->>'import_subject_id')::uuid;subject_scope:=nullif(p_test->>'subject_id','')::uuid;
 source_type:=coalesce(p_test->>'source_type','admin_created');
 if not exists(select 1 from public.subjects su join public.papers pa on pa.id=su.paper_id join public.exams ex on ex.id=pa.exam_id where su.id=sid and su.paper_id=pid and su.exam_id=eid and pa.exam_id=eid and su.is_active and pa.is_active and ex.is_active) then raise exception 'Select an active examination, paper and import subject';end if;
 if subject_scope is not null and subject_scope<>sid then raise exception 'Import subject must match test subject';end if;
 if p_apply then perform pg_advisory_xact_lock(hashtextextended(sid::text,0));end if;
 for row_item in select value from jsonb_array_elements(p_rows) loop
  idx:=idx+1;keytext:=trim(coalesce(row_item->>'question_key',''));patch:=coalesce(row_item->'patch','{}'::jsonb);qid:=null;vid:=null;
  begin
   if keytext='' or length(keytext)>240 or jsonb_typeof(patch) is distinct from 'object' then raise exception 'Invalid key or row';end if;
   if keytext=any(seen_keys) then raise exception 'Duplicate key in workbook';end if;seen_keys:=array_append(seen_keys,keytext);
   if exists(select 1 from jsonb_object_keys(patch) x(f) where f not in ('question','option_a','option_b','option_c','option_d','correct_answer','explanation','stimulus','difficulty','source_label','source_year','marks','negative_marks','unit','topic','question_format','list_i','list_ii','assertion','reason','statements')) then raise exception 'Unsupported workbook column';end if;
   normalized:=lower(regexp_replace(trim(coalesce(patch->>'question','')),'\s+',' ','g'));
   if normalized<>'' then
    if coalesce(patch->>'question_format','single_mcq') not in ('single_mcq','single_choice') then normalized:=normalized||'|'||lower(concat_ws('|',patch->>'list_i',patch->>'list_ii',patch->>'assertion',patch->>'reason',patch->>'statements',patch->>'stimulus'));end if;
    if normalized=any(seen_stems) then raise exception 'Repeated question text in workbook';end if;seen_stems:=array_append(seen_stems,normalized);
   end if;
   select * into q from public.questions where question_key=keytext for share;
   if found then qid:=q.id;
   elsif normalized<>'' and coalesce(patch->>'question_format','single_mcq') in ('single_mcq','single_choice') then
    select count(*),(array_agg(qq.id))[1] into found_count,match_id from public.questions qq join public.question_answer_keys kk on kk.question_id=qq.id join public.question_versions vv on vv.id=kk.current_version_id where qq.subject_id=sid and lower(regexp_replace(trim(coalesce(vv.prompt#>>'{stem,text}','')),'\s+',' ','g'))=normalized;
    if found_count>1 then raise exception 'Several bank records match; use the exact question key';end if;
    if found_count=1 then qid:=match_id;select * into q from public.questions where id=qid for share;end if;
   end if;
   if qid is not null then
    if q.exam_id<>eid or q.paper_id<>pid or q.subject_id<>sid then raise exception 'Existing question belongs to another academic context';end if;
    if q.status<>'approved' then raise exception 'Existing question is not approved; review it in Question Bank first';end if;
    select * into k from public.question_answer_keys where question_id=qid;
    select * into v from public.question_versions where id=k.current_version_id and question_id=qid;
    if not found or not exists(select 1 from public.question_version_answer_keys where question_version_id=v.id) then raise exception 'Current bank version unavailable';end if;
    vid:=v.id;
    if exists(select 1 from public.test_questions tq join public.tests t on t.id=tq.test_id where tq.question_id=qid and t.mode='live' and t.status='published' and t.ends_at>now()) then raise exception 'Question is reserved by an active/upcoming live test';end if;
    if patch<>'{}'::jsonb then
     if q.question_type<>'single_choice' then raise exception 'Use key only for a non-MCQ bank question';end if;
     for field in select jsonb_object_keys(patch) loop
      actual:=null;
      case field
       when 'question' then actual:=v.prompt#>>'{stem,text}';
       when 'correct_answer' then actual:=k.answer_key->>'correct_option_id';
       when 'stimulus' then actual:=v.stimulus->>'text';
       when 'explanation' then actual:=v.explanation->>'text';
       when 'difficulty' then actual:=q.difficulty::text;
       when 'source_label' then actual:=q.source_label;
       when 'source_year' then actual:=q.source_year::text;
       when 'marks' then actual:=v.default_marks::text;
       when 'negative_marks' then actual:=v.default_negative_marks::text;
       when 'unit' then select name into actual from public.units where id=q.unit_id;
       when 'topic' then select name into actual from public.topics where id=q.topic_id;
       when 'question_format' then actual:=coalesce(v.prompt->>'studio_format',v.prompt->>'instructions','single_mcq');if actual='single_choice' then actual:='single_mcq';end if;
       else if field in ('option_a','option_b','option_c','option_d') then select o->>'text' into actual from jsonb_array_elements(v.options) o where o->>'id'=upper(right(field,1));end if;
      end case;
      if trim(coalesce(patch->>field,''))<>'' then
       if field in ('marks','negative_marks') then
        if actual is null or (patch->>field)::numeric<>actual::numeric then raise exception 'Existing question differs in %; use key only or correct it in Question Bank',field;end if;
       elsif lower(regexp_replace(trim(coalesce(actual,'')),'\s+',' ','g'))<>lower(regexp_replace(trim(patch->>field),'\s+',' ','g')) then raise exception 'Existing question differs in %; use key only or correct it in Question Bank',field;end if;
      end if;
     end loop;
    end if;
    action_name:='reuse';
    if p_apply and (row_item->>'expected_kind' is distinct from action_name or row_item->>'expected_version' is distinct from vid::text) then raise exception 'Bank match changed since validation; validate again';end if;
    marks:=v.default_marks;neg:=v.default_negative_marks;
   else
    if normalized='' then raise exception 'New question text required (or supply an existing approved key)';end if;
    validation:=public.admin_question_studio_save('add',jsonb_build_object('exam_id',eid,'paper_id',pid,'subject_id',sid,'source_type',source_type),jsonb_build_array(jsonb_build_object('question_key',keytext,'patch',patch)),false);
    if coalesce((validation->>'errors')::integer,1)>0 then raise exception '%',coalesce(validation#>>'{rows,0,message}','Question validation failed');end if;
    action_name:='new';
    if p_apply then
     if row_item->>'expected_kind' is distinct from 'new' then raise exception 'Bank match changed since validation; validate again';end if;
     perform public.admin_question_studio_save('add',jsonb_build_object('exam_id',eid,'paper_id',pid,'subject_id',sid,'source_type',source_type),jsonb_build_array(jsonb_build_object('question_key',keytext,'patch',patch)),true);
     select qq.id,kk.current_version_id into qid,vid from public.questions qq join public.question_answer_keys kk on kk.question_id=qq.id where qq.question_key=keytext;
     if qid is null or vid is null then raise exception 'Question creation not confirmed';end if;new_ids:=array_append(new_ids,qid);
    end if;
    marks:=coalesce(nullif(patch->>'marks','')::numeric,2);neg:=coalesce(nullif(patch->>'negative_marks','')::numeric,0);
   end if;
   if qid is not null and qid=any(seen_ids) then raise exception 'Same bank question selected more than once';end if;
   if qid is not null then seen_ids:=array_append(seen_ids,qid);end if;
   if p_apply then selected_rows:=selected_rows||jsonb_build_array(jsonb_build_object('question_id',qid,'version_id',vid,'marks',marks,'negative_marks',neg,'section_title',coalesce(nullif(trim(row_item->>'section_title'),''),'General')));end if;
   result:=result||jsonb_build_array(jsonb_build_object('row',idx,'question_key',case when action_name='reuse' then q.question_key else keytext end,'kind',action_name,'version_id',vid,'question_id',qid,'marks',marks,'negative_marks',neg));
  exception when others then
   if p_apply then raise exception 'Excel row %: %',idx+1,SQLERRM;end if;
   result:=result||jsonb_build_array(jsonb_build_object('row',idx,'question_key',keytext,'kind','invalid','message',SQLERRM));
  end;
 end loop;
 if not p_apply then return jsonb_build_object('rows',result,'errors',(select count(*) from jsonb_array_elements(result) r where r->>'kind'='invalid'));end if;
 -- Add manually selected questions first, retaining their order and mark overrides.
 for item in select value from jsonb_array_elements(p_selected) loop
  qid:=(item->>'question_id')::uuid;
  if qid=any(seen_ids) then raise exception 'A manually selected question is also included in Excel';end if;seen_ids:=array_append(seen_ids,qid);
  select * into q from public.questions where id=qid for share;
  if not found or q.status<>'approved' or q.exam_id<>eid or q.paper_id<>pid or (subject_scope is not null and q.subject_id<>subject_scope) then raise exception 'Selected bank question is no longer eligible';end if;
  if exists(select 1 from public.test_questions tq join public.tests t on t.id=tq.test_id where tq.question_id=qid and t.mode='live' and t.status='published' and t.ends_at>now()) then raise exception 'Selected question is reserved by an active/upcoming live test';end if;
  select current_version_id into vid from public.question_answer_keys where question_id=qid;
  if vid is null then raise exception 'Selected question version unavailable';end if;
  marks:=(item->>'marks')::numeric;neg:=(item->>'negative_marks')::numeric;
  if marks is null or neg is null or marks<=0 or marks>100 or neg<0 or neg>marks then raise exception 'Invalid marks for selected question';end if;
  if item->>'expected_version' is not null and item->>'expected_version' is distinct from vid::text then raise exception 'Selected bank version changed; refresh selection';end if;
  manual_rows:=manual_rows||jsonb_build_array(jsonb_build_object('question_id',qid,'version_id',vid,'marks',marks,'negative_marks',neg,'section_title',coalesce(nullif(trim(item->>'section_title'),''),'General')));
 end loop;
 duration:=(p_test->>'duration_seconds')::integer;testmode:=(p_test->>'mode')::public.test_mode;
 if duration is null or duration not between 60 and 21600 or testmode is null or testmode not in ('practice','live') or trim(coalesce(p_test->>'title',''))='' then raise exception 'Enter valid test title, mode and duration';end if;
 insert into public.tests(exam_id,paper_id,subject_id,title,description,mode,creation_type,status,duration_seconds,total_marks,instructions,starts_at,ends_at,result_visibility,max_attempts,shuffle_questions,shuffle_options,show_solutions,created_by)
 values(eid,pid,subject_scope,trim(p_test->>'title'),nullif(trim(coalesce(p_test->>'description','')),''),testmode,'admin','draft',duration,0,coalesce(p_test->'instructions','[]'::jsonb),nullif(p_test->>'starts_at','')::timestamptz,nullif(p_test->>'ends_at','')::timestamptz,coalesce(nullif(p_test->>'result_visibility',''),'after_submission'),nullif(p_test->>'max_attempts','')::integer,coalesce((p_test->>'shuffle_questions')::boolean,false),coalesce((p_test->>'shuffle_options')::boolean,false),coalesce((p_test->>'show_solutions')::boolean,true),actor)
 returning id into test_id;
 selected_rows:=manual_rows||selected_rows;
 for item in select value from jsonb_array_elements(selected_rows) loop
  pos:=pos+1;marks:=(item->>'marks')::numeric;neg:=(item->>'negative_marks')::numeric;total:=total+marks;
  insert into public.test_questions(test_id,question_id,question_version_id,section_title,position,marks,negative_marks,is_compulsory)
  values(test_id,(item->>'question_id')::uuid,(item->>'version_id')::uuid,item->>'section_title',pos,marks,neg,true) returning id into tqid;
  insert into public.test_question_answer_keys(test_question_id,answer_key,evaluation_rules)
  select tqid,answer_key,evaluation_rules from public.question_version_answer_keys where question_version_id=(item->>'version_id')::uuid;
  if not found then raise exception 'Answer snapshot unavailable';end if;
 end loop;
 update public.tests set total_marks=total where id=test_id;
 insert into public.admin_audit_logs(admin_id,action,entity_type,entity_id,details) values(actor,'test_excel_draft_created','test',test_id,jsonb_build_object('question_count',pos,'new_question_ids',to_jsonb(new_ids)));
 return jsonb_build_object('test_id',test_id,'rows',result,'new_questions',cardinality(new_ids),'question_count',pos);
end $$;
revoke all on function public.admin_test_excel_workbook(jsonb,jsonb,jsonb,boolean) from public,anon;
grant execute on function public.admin_test_excel_workbook(jsonb,jsonb,jsonb,boolean) to authenticated;

-- Existing publish flow stays compatible, with an extra snapshot guard for Excel drafts.
create or replace function public.admin_publish_test(p_test_id uuid)
returns void language plpgsql security definer set search_path='' as $$
declare v_test public.tests%rowtype;v_count integer;v_admin uuid:=auth.uid();v_import jsonb;
begin
 if v_admin is null or not public.is_mockmaster_admin() then raise exception 'Admin access required' using errcode='42501';end if;
 select * into v_test from public.tests where id=p_test_id for update;
 if not found then raise exception 'Test not found';end if;
 if v_test.status<>'draft' then raise exception 'Only draft tests can be published';end if;
 select count(*) into v_count from public.test_questions where test_id=p_test_id;
 if v_count<1 then raise exception 'Add at least one question before publishing';end if;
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
end $$;

-- Prevent newly imported questions becoming general practice content during their published live window.
create or replace function public.guard_excel_live_question_approval()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.status='approved' and old.status is distinct from new.status and exists(
  select 1 from public.test_questions tq join public.tests t on t.id=tq.test_id
  join public.admin_audit_logs a on a.entity_type='test' and a.entity_id=t.id and a.action='test_excel_draft_created'
  where tq.question_id=new.id and t.mode='live' and t.status='published' and t.ends_at>now()
  and a.details->'new_question_ids' @> jsonb_build_array(new.id)
 ) then raise exception 'This new question is reserved for a published live test. Approve it after the test window closes';end if;
 return new;
end $$;
revoke all on function public.guard_excel_live_question_approval() from public,anon,authenticated;
create trigger guard_excel_live_question_approval before update of status on public.questions for each row execute function public.guard_excel_live_question_approval();
