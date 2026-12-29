
-- Stage-specific windows are absolute server timestamps, not client countdowns.
create function private.exam_rule_clock(p_attempt_id uuid,p_at timestamptz)
returns jsonb language sql stable set search_path='' as $$
 select jsonb_build_object('timing_mode',coalesce(r.rule_config->>'timing_mode','combined'),
 'server_time',p_at,'timer_started_at',a.timer_started_at,'expires_at',a.expires_at,
 'active_key',w.x->>'key','window_ends_at',case when w.x is not null then least(a.expires_at,a.timer_started_at+make_interval(secs=>(w.x->>'offset_seconds')::integer+(w.x->>'seconds')::integer)) else a.expires_at end,
 'remaining_seconds',greatest(0,extract(epoch from (a.expires_at-p_at))::integer),
 'window_remaining_seconds',case when w.x is not null then greatest(0,extract(epoch from (least(a.expires_at,a.timer_started_at+make_interval(secs=>(w.x->>'offset_seconds')::integer+(w.x->>'seconds')::integer))-p_at))::integer) else null end,
 'windows',coalesce(r.rule_config->'windows','[]'::jsonb))
 from public.test_attempts a join public.tests t on t.id=a.test_id left join public.exam_rule_versions r on r.id=t.exam_rule_version_id
 left join lateral(select x from jsonb_array_elements(coalesce(r.rule_config->'windows','[]'::jsonb)) x
 where a.timer_started_at is not null and p_at>=a.timer_started_at+make_interval(secs=>(x->>'offset_seconds')::integer)
 and p_at<a.timer_started_at+make_interval(secs=>(x->>'offset_seconds')::integer+(x->>'seconds')::integer) limit 1) w on true
 where a.id=p_attempt_id
$$;
revoke all on function private.exam_rule_clock(uuid,timestamptz) from public,anon,authenticated;
create function private.exam_rule_question_open(p_attempt_id uuid,p_test_question_id uuid,p_at timestamptz)
returns boolean language sql stable set search_path='' as $$
 select coalesce((
 select case when coalesce(r.rule_config->>'timing_mode','combined')='combined' then true
 else exists(select 1 from jsonb_array_elements(r.rule_config->'windows') w
 where (case when r.rule_config->>'timing_mode'='per_paper' then q.paper_id::text else tq.section_title end)=w->>'key'
 and a.timer_started_at is not null and p_at>=a.timer_started_at+make_interval(secs=>(w->>'offset_seconds')::integer)
 and p_at<a.timer_started_at+make_interval(secs=>(w->>'offset_seconds')::integer+(w->>'seconds')::integer)) end
 from public.test_attempts a join public.tests t on t.id=a.test_id
 join public.test_questions tq on tq.test_id=t.id and tq.id=p_test_question_id join public.questions q on q.id=tq.question_id
 left join public.exam_rule_versions r on r.id=t.exam_rule_version_id where a.id=p_attempt_id
 ),false)
$$;
revoke all on function private.exam_rule_question_open(uuid,uuid,timestamptz) from public,anon,authenticated;
create function public.student_get_exam_rule_clock(p_attempt_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null then raise exception 'Authentication required' using errcode='28000';end if;
 if not exists(select 1 from public.test_attempts a where a.id=p_attempt_id and a.student_id=auth.uid() and a.status='in_progress') then raise exception 'Active attempt not found';end if;
 return private.exam_rule_clock(p_attempt_id,clock_timestamp());
end $$;
revoke all on function public.student_get_exam_rule_clock(uuid) from public,anon;
grant execute on function public.student_get_exam_rule_clock(uuid) to authenticated;

-- Store qualification context at attempt creation, not on later profile edits.
alter table public.test_attempts add column exam_rule_profile jsonb;
create function private.capture_attempt_rule_profile()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 select jsonb_build_object('category',ep.category,'goal',ep.qualification_goal,'subject_id',ep.selected_subject_id,'cycle',ep.target_exam_cycle)
 into new.exam_rule_profile from public.tests t join public.student_exam_preferences ep on ep.exam_id=t.exam_id and ep.student_id=new.student_id
 where t.id=new.test_id and t.exam_rule_version_id is not null;
 return new;
end $$;
revoke all on function private.capture_attempt_rule_profile() from public,anon,authenticated;
create trigger capture_attempt_rule_profile before insert on public.test_attempts for each row execute function private.capture_attempt_rule_profile();

create function public.student_get_mock_qualification(p_attempt_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare a public.test_attempts%rowtype; t public.tests%rowtype; r public.exam_rule_versions%rowtype; c jsonb; s record; qualifies boolean; overall boolean; sections jsonb:='[]'; section_score numeric; threshold numeric; actual numeric; category text; goal text;
begin
 if auth.uid() is null then raise exception 'Authentication required' using errcode='28000';end if;
 select * into a from public.test_attempts where id=p_attempt_id and student_id=auth.uid();
 if not found or not public.student_result_released(a.id,false) then raise exception 'Result unavailable';end if;
 select * into t from public.tests where id=a.test_id;
 select * into r from public.exam_rule_versions where id=t.exam_rule_version_id;
 if not found then return jsonb_build_object('status','not_configured');end if;
 category:=lower(trim(coalesce(a.exam_rule_profile->>'category','')));goal:=lower(trim(coalesce(a.exam_rule_profile->>'goal','')));
 select x into c from jsonb_array_elements(r.rule_config->'qualification') x
 where lower(trim(x->>'goal'))=goal and lower(trim(x->>'category')) in (category,'*')
 order by case when lower(trim(x->>'category'))=category then 0 else 1 end limit 1;
 if not found then return jsonb_build_object('status','not_configured','rule_version',r.version_number);end if;
 actual:=case when c->>'unit'='percentage' then a.score*100/nullif(a.max_score,0) else a.score end;
 threshold:=(c->>'minimum')::numeric;overall:=coalesce(actual>=threshold,false);qualifies:=overall;
 if c ? 'section_minimums' and c->'section_minimums'<>'{}'::jsonb and not public.student_result_released(a.id,true) then
  return jsonb_build_object('status','section_details_restricted','overall_met',overall,'rule_version',r.version_number,'simulation_only',true);
 end if;
 for s in select * from jsonb_each_text(coalesce(c->'section_minimums','{}'::jsonb)) loop
  select coalesce(sum(sr.awarded_marks),0) into section_score from public.student_responses sr join public.test_questions tq on tq.id=sr.test_question_id where sr.attempt_id=a.id and tq.test_id=t.id and tq.section_title=s.key;
  qualifies:=qualifies and section_score>=s.value::numeric;
  sections:=sections||jsonb_build_array(jsonb_build_object('section',s.key,'minimum',s.value::numeric,'score',section_score,'met',section_score>=s.value::numeric));
 end loop;
 return jsonb_build_object('status','evaluated','simulation_only',true,'rule_version',r.version_number,'goal',c->>'goal','category',category,'unit',c->>'unit','threshold',threshold,'actual',actual,'overall_met',overall,'sections',sections,'meets_configured_threshold',qualifies);
end $$;
revoke all on function public.student_get_mock_qualification(uuid) from public,anon;
grant execute on function public.student_get_mock_qualification(uuid) to authenticated;
-- Read defaults through an authorized stage-scoped API; consumption by generated tests is a later integration.
create function public.student_get_exam_mode_defaults(p_stage_id uuid,p_mode text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare eid uuid; result jsonb;
begin
 if auth.uid() is null then raise exception 'Authentication required' using errcode='28000';end if;
 select exam_id into eid from public.exam_stages where id=p_stage_id;
 if not public.student_context_allowed(eid,null,null) then raise exception 'Exam unavailable for your profile';end if;
 if p_mode not in ('quick_practice','smart_quiz','custom_test','live_test','pyq','full_length') then raise exception 'Invalid test mode';end if;
 select jsonb_build_object('rule_id',r.id,'version',r.version_number,'defaults',coalesce(r.rule_config->'practice_defaults'->p_mode,'{}'::jsonb),'languages',r.rule_config->'languages')
 into result from public.exam_rule_versions r join public.exam_full_length_patterns f on f.stage_id=r.stage_id and f.revision=r.pattern_revision and f.enabled
 where r.stage_id=p_stage_id order by r.version_number desc limit 1;
 return coalesce(result,'{}'::jsonb);
end $$;
revoke all on function public.student_get_exam_mode_defaults(uuid,text) from public,anon;
grant execute on function public.student_get_exam_mode_defaults(uuid,text) to authenticated;

CREATE OR REPLACE FUNCTION public.student_start_rule_full_length_test(p_test_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
end $function$
;

revoke all on function public.student_start_rule_full_length_test(uuid) from public,anon;
grant execute on function public.student_start_rule_full_length_test(uuid) to authenticated;

CREATE OR REPLACE FUNCTION public.student_start_full_length_test(p_test_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare actor uuid:=auth.uid();t public.tests%rowtype;aid uuid;attempt_no integer;n integer;shuffle boolean;
begin
 if actor is null then raise exception 'Authentication required' using errcode='28000';end if;
 select tt.* into t from public.tests tt join public.exams e on e.id=tt.exam_id and e.is_active and e.engine_ready where tt.id=p_test_id and tt.test_category='full_length' and tt.status='published' and tt.mode='practice' and tt.creation_type='admin' for share of tt;
 if not found or not exists(select 1 from public.student_exam_preferences ep where ep.student_id=actor and ep.exam_id=t.exam_id and (t.subject_id is null or ep.selected_subject_id=t.subject_id)) then raise exception 'Published mock unavailable for your examination profile';end if;
 if exists(select 1 from public.exam_rule_versions r where r.id=t.exam_rule_version_id and r.rule_config->>'timing_mode'<>'combined') then raise exception 'This mock requires the section-aware client';end if;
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
end $function$
;

CREATE OR REPLACE FUNCTION public.student_list_rule_full_length_tests()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare actor uuid:=auth.uid();result jsonb;
begin
 if actor is null then raise exception 'Authentication required' using errcode='28000';end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',t.id,'title',t.title,'description',t.description,'exam_id',e.id,'exam_name',e.name,'subject_name',su.name,'stage_name',coalesce(t.full_length_pattern->>'stage_name','Full-length'),'timing_mode',coalesce((select rule_config->>'timing_mode' from public.exam_rule_versions where id=t.exam_rule_version_id),'combined'),'question_count',coalesce((t.full_length_pattern->>'total_questions')::integer,150),'duration_seconds',t.duration_seconds,'total_marks',t.total_marks,'max_attempts',t.max_attempts,'show_solutions',t.show_solutions,'attempts',coalesce(a.n,0),'previous_score',a.score,'previous_max_score',a.max_score,'has_active_attempt',coalesce(a.active,false)) order by t.published_at desc,t.id),'[]'::jsonb) into result
 from public.tests t join public.exams e on e.id=t.exam_id and e.is_active and e.engine_ready
 left join public.subjects su on su.id=t.subject_id
 left join lateral(select count(*) n,bool_or(aa.status='in_progress' and (aa.timer_started_at is null or aa.expires_at>now())) active,(array_agg(aa.score order by aa.submitted_at desc nulls last) filter(where aa.status in ('submitted','auto_submitted')))[1] score,(array_agg(aa.max_score order by aa.submitted_at desc nulls last) filter(where aa.status in ('submitted','auto_submitted')))[1] max_score from public.test_attempts aa where aa.test_id=t.id and aa.student_id=actor) a on true
 where t.status='published' and t.mode='practice' and t.creation_type='admin' and t.test_category='full_length'
 and exists(select 1 from public.student_exam_preferences ep where ep.student_id=actor and ep.exam_id=t.exam_id and (t.subject_id is null or ep.selected_subject_id=t.subject_id))
 and public.full_length_snapshot_ready(t.id);
 return result;
end $function$
;

revoke all on function public.student_list_rule_full_length_tests() from public,anon;
grant execute on function public.student_list_rule_full_length_tests() to authenticated;

CREATE OR REPLACE FUNCTION public.student_list_full_length_tests()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare actor uuid:=auth.uid();result jsonb;
begin
 if actor is null then raise exception 'Authentication required' using errcode='28000';end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',t.id,'title',t.title,'description',t.description,'exam_id',e.id,'exam_name',e.name,'subject_name',su.name,'stage_name',coalesce(t.full_length_pattern->>'stage_name','Full-length'),'question_count',coalesce((t.full_length_pattern->>'total_questions')::integer,150),'duration_seconds',t.duration_seconds,'total_marks',t.total_marks,'max_attempts',t.max_attempts,'show_solutions',t.show_solutions,'attempts',coalesce(a.n,0),'previous_score',a.score,'previous_max_score',a.max_score,'has_active_attempt',coalesce(a.active,false)) order by t.published_at desc,t.id),'[]'::jsonb) into result
 from public.tests t join public.exams e on e.id=t.exam_id and e.is_active and e.engine_ready
 left join public.subjects su on su.id=t.subject_id
 left join lateral(select count(*) n,bool_or(aa.status='in_progress' and (aa.timer_started_at is null or aa.expires_at>now())) active,(array_agg(aa.score order by aa.submitted_at desc nulls last) filter(where aa.status in ('submitted','auto_submitted')))[1] score,(array_agg(aa.max_score order by aa.submitted_at desc nulls last) filter(where aa.status in ('submitted','auto_submitted')))[1] max_score from public.test_attempts aa where aa.test_id=t.id and aa.student_id=actor) a on true
 where t.status='published' and t.mode='practice' and t.creation_type='admin' and t.test_category='full_length'
 and exists(select 1 from public.student_exam_preferences ep where ep.student_id=actor and ep.exam_id=t.exam_id and (t.subject_id is null or ep.selected_subject_id=t.subject_id))
 and public.full_length_snapshot_ready(t.id) and not exists(select 1 from public.exam_rule_versions r where r.id=t.exam_rule_version_id and r.rule_config->>'timing_mode'<>'combined');
 return result;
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
  -- Older clients prefetch all questions. Start the authoritative clock before serving content.
  perform public.student_begin_attempt(p_attempt_id);
  select * into v_attempt from public.test_attempts where id=p_attempt_id and student_id=v_student;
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
  where tq.test_id=v_attempt.test_id and private.exam_rule_question_open(v_attempt.id,tq.id,clock_timestamp());
  return jsonb_build_object('attempt_id',v_attempt.id,'status',v_attempt.status,'timer_started_at',v_attempt.timer_started_at,'expires_at',v_attempt.expires_at,'title',v_test.title,'duration_seconds',v_test.duration_seconds,'exam_clock',private.exam_rule_clock(v_attempt.id,clock_timestamp()),'questions',v_items);
end;
$function$
;

CREATE OR REPLACE FUNCTION public.student_save_practice_response(p_attempt_id uuid, p_test_question_id uuid, p_response jsonb, p_marked_for_review boolean DEFAULT false)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare actor uuid:=auth.uid(); a public.test_attempts%rowtype; t public.tests%rowtype; v public.question_versions%rowtype; response_value jsonb:=p_response;
begin
 if actor is null then raise exception 'Authentication required' using errcode='28000';end if;
 select * into a from public.test_attempts where id=p_attempt_id and student_id=actor for update;
 if not found or a.status<>'in_progress' or a.timer_started_at is null or a.expires_at is null or a.expires_at<=clock_timestamp() then raise exception 'Attempt not started or expired';end if;
 select * into t from public.tests where id=a.test_id;
 if t.mode='live' and (t.status<>'published' or t.starts_at is null or t.starts_at>clock_timestamp() or t.ends_at is null or t.ends_at<=clock_timestamp()) then raise exception 'Live test outside its window';end if;
 select vv.* into v from public.test_questions tq join public.question_versions vv on vv.id=tq.question_version_id where tq.id=p_test_question_id and tq.test_id=a.test_id;
 if not found then raise exception 'Question not assigned to this attempt';end if;
 if not private.exam_rule_question_open(a.id,p_test_question_id,clock_timestamp()) then raise exception 'This paper or section is not currently open';end if;
 if response_value in ('null'::jsonb,'""'::jsonb,'[]'::jsonb) then response_value:=null;end if;
 if response_value is not null then
  if pg_column_size(response_value)>8192 then raise exception 'Response is too large';end if;
  if v.question_type='single_choice' and (jsonb_typeof(response_value)<>'string' or not exists(select 1 from jsonb_array_elements(v.options) o where o->>'id'=response_value#>>'{}')) then raise exception 'Invalid option for this question';end if;
  if v.question_type='multiple_choice' then
   if jsonb_typeof(response_value)<>'array' then raise exception 'Invalid multiple-choice response';end if;
   if exists(select 1 from jsonb_array_elements(response_value) x where jsonb_typeof(x)<>'string' or not exists(select 1 from jsonb_array_elements(v.options)o where o->>'id'=x#>>'{}')) or (select count(distinct x) from jsonb_array_elements(response_value)x)<>jsonb_array_length(response_value) then raise exception 'Invalid multiple-choice options';end if;
  end if;
 end if;
 update public.student_responses set response=response_value,is_marked_for_review=coalesce(p_marked_for_review,false),is_visited=true,last_saved_at=clock_timestamp()
 where attempt_id=p_attempt_id and test_question_id=p_test_question_id;
 if not found then raise exception 'Response not found';end if;
end $function$
;

CREATE OR REPLACE FUNCTION public.can_read_question_image_snapshot(p_path text)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare actor uuid:=auth.uid(); ref jsonb;
begin
 if actor is null then return false;end if;
 if public.is_mockmaster_admin() then return true;end if;
 if p_path is null or length(p_path)>1024 then return false;end if;
 ref:=jsonb_build_object('assets',jsonb_build_array(jsonb_build_object('storage_bucket','Question Image','storage_path',p_path)));
 return exists(select 1 from public.test_attempts a join public.tests t on t.id=a.test_id
 join public.test_questions tq on tq.test_id=t.id join public.question_versions v on v.id=tq.question_version_id
 where a.student_id=actor and (
 ((v.prompt @> ref or v.stimulus @> ref or v.options @> jsonb_build_array(ref)) and
 ((a.status='in_progress' and a.timer_started_at is not null and a.timer_started_at<=now() and a.expires_at>now()
 and private.exam_rule_question_open(a.id,tq.id,clock_timestamp())
 and (t.mode<>'live' or (t.status='published' and t.starts_at<=now() and t.ends_at>now())))
 or public.student_result_released(a.id,false)))
 or (v.explanation @> ref and public.student_result_released(a.id,true))
 ));
end $function$
;
