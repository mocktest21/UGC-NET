CREATE OR REPLACE FUNCTION public.admin_create_test(p_test jsonb, p_questions jsonb, p_publish boolean DEFAULT false)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_test_id uuid;
  v_admin uuid := auth.uid();
  v_question jsonb;
  v_question_id uuid;
  v_version_id uuid;
  v_test_question_id uuid;
  v_position integer := 0;
  v_total_marks numeric(10,2) := 0;
  v_mode public.test_mode;
  v_status public.test_status := 'draft';
  v_duration integer;
  v_count integer;
begin
  perform question_report_private.require_admin();
  if v_admin is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if jsonb_typeof(p_questions) <> 'array' then
    raise exception 'Questions must be supplied as an array';
  end if;
  v_count := jsonb_array_length(p_questions);
  if v_count < 1 or v_count > 300 then
    raise exception 'A test must contain between 1 and 300 questions';
  end if;
  if coalesce(trim(p_test->>'title'),'') = '' then
    raise exception 'Test title is required';
  end if;
  p_test:=private.legacy_test_config(p_test,v_count);
  v_duration := coalesce(nullif(p_test->>'duration_seconds','')::integer,0);
  if v_duration < 60 or v_duration > 21600 then
    raise exception 'Duration must be between 1 minute and 6 hours';
  end if;
  if nullif(p_test->>'exam_id','') is null or not exists(select 1 from public.exams e where e.id=(p_test->>'exam_id')::uuid and e.is_active and e.engine_ready) then raise exception 'Select an active configured exam';end if;
  perform pg_advisory_xact_lock(hashtextextended('phase1:publish:'||(p_test->>'exam_id'),0));
  if nullif(p_test->>'paper_id','') is not null and not exists(select 1 from public.papers p where p.id=(p_test->>'paper_id')::uuid and p.exam_id=(p_test->>'exam_id')::uuid and p.is_active) then raise exception 'Paper does not belong to the exam';end if;
  if nullif(p_test->>'subject_id','') is not null and not exists(select 1 from public.subjects s where s.id=(p_test->>'subject_id')::uuid and s.exam_id=(p_test->>'exam_id')::uuid and s.paper_id=nullif(p_test->>'paper_id','')::uuid and s.is_active) then raise exception 'Subject does not belong to the selected paper';end if;
  v_mode := coalesce(nullif(p_test->>'mode','')::public.test_mode,'practice');
  if p_publish and v_mode='live' and (nullif(p_test->>'starts_at','') is null or nullif(p_test->>'ends_at','') is null) then
    raise exception 'Live tests require a start and end date/time before publishing';
  end if;
  if p_publish and v_mode='live' and (p_test->>'ends_at')::timestamptz <= (p_test->>'starts_at')::timestamptz then
    raise exception 'Live test end time must be after its start time';
  end if;

  insert into public.tests(
    exam_id,paper_id,subject_id,title,description,mode,creation_type,status,
    duration_seconds,total_marks,instructions,starts_at,ends_at,result_visibility,
    max_attempts,shuffle_questions,shuffle_options,show_solutions,created_by,published_at
  ) values (
    nullif(p_test->>'exam_id','')::uuid,
    nullif(p_test->>'paper_id','')::uuid,
    nullif(p_test->>'subject_id','')::uuid,
    trim(p_test->>'title'),
    nullif(trim(coalesce(p_test->>'description','')),''),
    v_mode,'admin',v_status,
    v_duration,0,
    coalesce(p_test->'instructions','[]'::jsonb),
    nullif(p_test->>'starts_at','')::timestamptz,
    nullif(p_test->>'ends_at','')::timestamptz,
    coalesce(nullif(p_test->>'result_visibility',''),'after_submission'),
    nullif(p_test->>'max_attempts','')::integer,
    coalesce((p_test->>'shuffle_questions')::boolean,false),
    coalesce((p_test->>'shuffle_options')::boolean,false),
    coalesce((p_test->>'show_solutions')::boolean,true),
    v_admin,null
  ) returning id into v_test_id;

  for v_question in select value from jsonb_array_elements(p_questions) loop
    v_question:=v_question||jsonb_build_object('marks',p_test->'marks','negative_marks',p_test->'negative_marks');
    v_question_id := (v_question->>'question_id')::uuid;
    v_position := v_position + 1;
    if not exists(select 1 from public.questions q where q.id=v_question_id and q.status='approved') then
      raise exception 'Only approved questions can be added to a test. Question % is not approved.',v_question_id;
    end if;
    if not exists(select 1 from public.questions q where q.id=v_question_id and q.exam_id=(p_test->>'exam_id')::uuid and (nullif(p_test->>'paper_id','') is null or q.paper_id=(p_test->>'paper_id')::uuid) and (nullif(p_test->>'subject_id','') is null or q.subject_id=(p_test->>'subject_id')::uuid)) then raise exception 'Question does not belong to the selected academic context';end if;
    if exists(select 1 from public.test_questions tq join public.tests t on t.id=tq.test_id where tq.question_id=v_question_id and t.mode='live' and t.status='published' and t.ends_at>now()) then raise exception 'Question reserved by an active/upcoming live test';end if;
    if coalesce(nullif(v_question->>'marks','')::numeric,2)<=0 or coalesce(nullif(v_question->>'negative_marks','')::numeric,0)<0 or coalesce(nullif(v_question->>'negative_marks','')::numeric,0)>coalesce(nullif(v_question->>'marks','')::numeric,2) then raise exception 'Invalid question marking';end if;
    select current_version_id into v_version_id from public.question_answer_keys where question_id=v_question_id;
    if v_question->>'expected_version' is not null and v_question->>'expected_version' is distinct from v_version_id::text then raise exception 'Question version changed; refresh selection';end if;
    if v_version_id is null then
      raise exception 'Question % has no saved version',v_question_id;
    end if;
    if not exists(select 1 from public.question_version_answer_keys k where k.question_version_id=v_version_id) then
      raise exception 'Question % has no answer key for its latest version',v_question_id;
    end if;
    insert into public.test_questions(test_id,question_id,question_version_id,section_title,position,marks,negative_marks,is_compulsory)
    values(
      v_test_id,v_question_id,v_version_id,
      coalesce(nullif(trim(v_question->>'section_title'),''),'General'),
      v_position,
      coalesce(nullif(v_question->>'marks','')::numeric,2),
      coalesce(nullif(v_question->>'negative_marks','')::numeric,0),
      coalesce((v_question->>'is_compulsory')::boolean,true)
    ) returning id into v_test_question_id;
    insert into public.test_question_answer_keys(test_question_id,answer_key,evaluation_rules)
    select v_test_question_id,k.answer_key,k.evaluation_rules
    from public.question_version_answer_keys k where k.question_version_id=v_version_id;
    v_total_marks := v_total_marks + coalesce(nullif(v_question->>'marks','')::numeric,2);
  end loop;

  update public.tests set total_marks=v_total_marks,mode_default_rule_id=(p_test->>'mode_default_rule_id')::uuid where id=v_test_id;
  if p_publish then perform public.admin_publish_test(v_test_id);end if;
  insert into public.admin_audit_logs(admin_id,action,entity_type,entity_id,details)
  values(v_admin,case when p_publish then 'test_created_and_published' else 'test_created_draft' end,
    'test',v_test_id,jsonb_build_object('question_count',v_count,'mode',v_mode));
  return v_test_id;
end;
$function$;
CREATE OR REPLACE FUNCTION public.admin_repost_live_test(p_source_id uuid, p_title text, p_starts_at timestamp with time zone, p_ends_at timestamp with time zone, p_use_latest boolean DEFAULT false)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare actor uuid:=auth.uid();t public.tests%rowtype;tid uuid;tqid uuid;item record;vid uuid;n integer;reserved uuid[]:='{}'; cfg jsonb;
begin
 perform question_report_private.require_admin();
 if trim(coalesce(p_title,''))='' or p_starts_at is null or p_ends_at is null or p_starts_at<=now() or p_ends_at<=p_starts_at or p_use_latest is null then raise exception 'Enter a name and valid future schedule';end if;
 select * into t from public.tests where id=p_source_id and mode='live' and status='published' and ends_at<=now() for share;
 if not found then raise exception 'Only completed published live tests can be reposted';end if;
 select count(*) into n from public.test_questions where test_id=t.id;if n not between 1 and 300 then raise exception 'Source test question set unavailable';end if;
 cfg:=private.legacy_test_config(jsonb_build_object('exam_id',t.exam_id,'paper_id',t.paper_id,'mode','live'),n);
 if exists(select 1 from public.test_questions tq join public.questions q on q.id=tq.question_id where tq.test_id=t.id and (q.status='archived' or private.assessment_question_reserved(q.id))) then raise exception 'Source contains archived questions; review before reposting';end if;
 if exists(select 1 from public.test_questions tq join public.test_questions busy on busy.question_id=tq.question_id join public.tests bt on bt.id=busy.test_id where tq.test_id=t.id and bt.mode='live' and bt.status='published' and bt.ends_at>now()) then raise exception 'Source questions are reserved by another active/upcoming live test';end if;
 insert into public.tests(exam_id,paper_id,subject_id,title,description,mode,creation_type,status,duration_seconds,total_marks,instructions,starts_at,ends_at,result_visibility,max_attempts,shuffle_questions,shuffle_options,show_solutions,created_by,source_live_test_id,test_category,mode_default_rule_id)
 values(t.exam_id,t.paper_id,t.subject_id,trim(p_title),t.description,'live','admin','draft',(cfg->>'duration_seconds')::int,n*(cfg->>'marks')::numeric,t.instructions,p_starts_at,p_ends_at,cfg->>'result_visibility',1,false,false,(cfg->>'show_solutions')::boolean,actor,t.id,t.test_category,(cfg->>'mode_default_rule_id')::uuid) returning id into tid;
 for item in select tq.* from public.test_questions tq where tq.test_id=t.id order by position loop
  vid:=item.question_version_id;
  if p_use_latest then select current_version_id into vid from public.question_answer_keys where question_id=item.question_id;if vid is null then raise exception 'Latest version missing';end if;end if;
  insert into public.test_questions(test_id,question_id,question_version_id,section_title,position,marks,negative_marks,is_compulsory)
  values(tid,item.question_id,vid,item.section_title,item.position,(cfg->>'marks')::numeric,(cfg->>'negative_marks')::numeric,item.is_compulsory) returning id into tqid;
  if p_use_latest then insert into public.test_question_answer_keys(test_question_id,answer_key,evaluation_rules) select tqid,answer_key,evaluation_rules from public.question_version_answer_keys where question_version_id=vid;
  else insert into public.test_question_answer_keys(test_question_id,answer_key,evaluation_rules) select tqid,answer_key,evaluation_rules from public.test_question_answer_keys where test_question_id=item.id;end if;
  if not found then raise exception 'Source answer snapshot unavailable';end if;
 end loop;
 insert into public.admin_audit_logs(admin_id,action,entity_type,entity_id,details) values(actor,'live_test_reposted','test',tid,jsonb_build_object('source_test_id',t.id,'question_count',n,'use_latest',p_use_latest));
 return tid;
end $function$;
CREATE OR REPLACE FUNCTION public.admin_publish_test(p_test_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_test public.tests%rowtype;v_count integer;v_admin uuid:=auth.uid();v_import jsonb;
begin
 perform question_report_private.require_admin();
 select * into v_test from public.tests where id=p_test_id for update;
 if not found then raise exception 'Test not found';end if;
 if v_test.status<>'draft' then raise exception 'Only draft tests can be published';end if;
 select count(*) into v_count from public.test_questions where test_id=p_test_id;
 if v_count<1 then raise exception 'Add at least one question before publishing';end if;
 perform pg_advisory_xact_lock(hashtextextended('phase1:publish:'||v_test.exam_id::text,0));
 if exists(select 1 from public.test_questions own join public.test_questions other on other.question_id=own.question_id join public.tests t on t.id=other.test_id where own.test_id=p_test_id and t.id<>p_test_id and t.mode='live' and t.status='published' and t.ends_at>now()) then raise exception 'One or more questions are reserved by an active/upcoming live test';end if;
 if exists(select 1 from public.test_questions tq join public.questions q on q.id=tq.question_id where tq.test_id=p_test_id and (q.exam_id is distinct from v_test.exam_id or (v_test.test_category<>'full_length' and ((v_test.paper_id is not null and q.paper_id<>v_test.paper_id) or (v_test.subject_id is not null and q.subject_id<>v_test.subject_id))))) then raise exception 'Test contains questions outside its academic context';end if;
 if exists(select 1 from public.test_questions tq where tq.test_id=p_test_id and (tq.marks<=0 or tq.negative_marks>tq.marks or not exists(select 1 from public.test_question_answer_keys k where k.test_question_id=tq.id))) then raise exception 'Test has invalid marks or missing answer snapshots';end if;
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
end $function$;;
