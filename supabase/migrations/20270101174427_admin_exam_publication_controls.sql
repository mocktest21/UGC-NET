-- Publication is an administrator-only, audited operation. No exam is published by this migration.
create or replace function student_admin_private.exam_publication_report(p_exam_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
 e public.exams%rowtype; st public.exam_stages%rowtype; fp public.exam_full_length_patterns%rowtype; rv public.exam_rule_versions%rowtype;
 issues text[] := '{}'; stage_count int := 0; report jsonb; enrolled bigint; running bigint; approved bigint; missing_subjects bigint;
 section_count int; expected_windows jsonb; actual_windows jsonb;
begin
 if auth.uid() is null or not public.is_mockmaster_admin() then raise exception 'Administrator access required' using errcode='42501'; end if;
 select * into e from public.exams where id=p_exam_id;
 if not found then raise exception 'Examination not found'; end if;
 select count(*) into enrolled from public.student_exam_preferences where exam_id=e.id;
 select count(*) into running from public.test_attempts a join public.tests t on t.id=a.test_id where t.exam_id=e.id and a.status='in_progress';
 select count(*) into approved from public.questions where exam_id=e.id and status='approved';
 if approved=0 then issues:=array_append(issues,'Upload and approve questions before publishing'); end if;
 for st in select * from public.exam_stages where exam_id=e.id order by display_order loop
  stage_count:=stage_count+1;
  report:=public.admin_validate_academic_stage(st.id);
  if not coalesce((report->>'matches')::boolean,false) then
   issues:=issues||array(select st.name||': '||x from jsonb_array_elements_text(coalesce(report->'issues','[]'::jsonb)) x);
  end if;
  if not exists(select 1 from public.papers p where p.stage_id=st.id and p.is_active and p.is_compulsory) then issues:=array_append(issues,st.name||': add an active compulsory paper'); end if;
  select count(*) into missing_subjects from public.subjects s join public.papers p on p.id=s.paper_id
   where p.stage_id=st.id and p.is_active and s.is_active and not exists(select 1 from public.units u join public.topics t on t.unit_id=u.id where u.subject_id=s.id and u.is_active and t.is_active);
  if missing_subjects>0 then issues:=array_append(issues,st.name||': complete active units and topics for every active subject'); end if;
  select count(*) into missing_subjects from public.subjects s join public.papers p on p.id=s.paper_id
   where p.stage_id=st.id and p.is_active and s.is_active and not exists(select 1 from public.questions q where q.exam_id=e.id and q.paper_id=p.id and q.subject_id=s.id and q.status='approved');
  if missing_subjects>0 then issues:=array_append(issues,st.name||': '||missing_subjects||' active subject(s) have no approved questions'); end if;
  select * into fp from public.exam_full_length_patterns where stage_id=st.id;
  if not found or not fp.enabled then
   issues:=array_append(issues,st.name||': save and enable the full-length mock pattern');
   continue;
  end if;
  if fp.total_questions is distinct from st.total_questions or fp.total_marks is distinct from st.total_marks or fp.duration_minutes is distinct from st.duration_minutes then
   issues:=array_append(issues,st.name||': full-length pattern totals differ from the stage');
  end if;
  if exists(select 1 from jsonb_array_elements(fp.blocks) b where not exists(select 1 from public.papers p where p.id=(b->>'paper_id')::uuid and p.stage_id=st.id and p.is_active and (b->>'subject_id' is null or exists(select 1 from public.subjects s where s.id=(b->>'subject_id')::uuid and s.paper_id=p.id and s.is_active)))) then
   issues:=array_append(issues,st.name||': a mock block refers to an inactive paper or subject');
  end if;
  select * into rv from public.exam_rule_versions where stage_id=st.id order by version_number desc limit 1;
  if not found or rv.pattern_revision is distinct from fp.revision then
   issues:=array_append(issues,st.name||': save a current exam rule version');
   continue;
  end if;
  select count(*) into section_count from public.paper_sections ps join public.papers p on p.id=ps.paper_id join public.paper_rules pr on pr.paper_id=p.id where p.stage_id=st.id and p.is_active and p.is_compulsory and ps.is_compulsory and pr.timing_mode='section';
  if section_count>0 then
   -- For mandatory sectional paths, each configured mock block and time window must match its linked subject and section.
   if rv.rule_config->>'timing_mode' is distinct from 'per_section' or jsonb_array_length(fp.blocks)<>section_count or exists(
    select 1 from public.paper_sections ps join public.papers p on p.id=ps.paper_id join public.paper_rules pr on pr.paper_id=p.id
    where p.stage_id=st.id and p.is_active and p.is_compulsory and ps.is_compulsory and pr.timing_mode='section'
    and not exists(select 1 from jsonb_array_elements(fp.blocks) b join public.subject_section_links l on l.subject_id=(b->>'subject_id')::uuid and l.paper_id=p.id and l.section_id=ps.id
     where (b->>'paper_id')::uuid=p.id and (b->>'question_count')::int=ps.question_count and (b->>'marks')::numeric=coalesce(ps.marks_per_correct,pr.marks_per_correct,st.marks_per_correct) and (b->>'negative_marks')::numeric=coalesce(ps.negative_marks,pr.negative_marks,st.negative_marks_per_incorrect)
      and exists(select 1 from jsonb_array_elements(coalesce(rv.rule_config->'windows','[]'::jsonb)) w where w->>'key'=b->>'label' and (w->>'seconds')::int=ps.duration_minutes*60))
   ) then issues:=array_append(issues,st.name||': match mock blocks and sectional timers to the academic sections');end if;
  end if;
 end loop;
 if stage_count=0 then issues:=array_append(issues,'Create an examination stage');end if;
 return jsonb_build_object('exam_id',e.id,'is_active',e.is_active,'engine_ready',e.engine_ready,'approved_questions',approved,'stage_count',stage_count,'enrolled_students',enrolled,'in_progress_attempts',running,'issues',to_jsonb(issues),'can_publish',not e.is_active and cardinality(issues)=0,'can_unpublish',e.is_active and enrolled=0 and running=0);
end $$;

create or replace function student_admin_private.set_exam_publication(p_exam_id uuid,p_publish boolean,p_confirm_code text,p_engine_verified boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare e public.exams%rowtype; r jsonb; actor uuid:=auth.uid();
begin
 if actor is null or not public.is_mockmaster_admin() then raise exception 'Administrator access required' using errcode='42501'; end if;
 if p_publish is null then raise exception 'Choose a publication action';end if;
 select * into e from public.exams where id=p_exam_id for update;
 if not found then raise exception 'Examination not found';end if;
 if p_confirm_code is distinct from e.code then raise exception 'Type the exact examination code to confirm';end if;
 if e.is_active=p_publish then raise exception 'Publication status changed. Refresh the page';end if;
 r:=student_admin_private.exam_publication_report(e.id);
 if p_publish then
  if not coalesce((r->>'can_publish')::boolean,false) then raise exception 'Publication checks failed: %',r->'issues';end if;
  if p_engine_verified is distinct from true then raise exception 'Confirm that the student test engine has been tested';end if;
  update public.exams set is_active=true,engine_ready=true where id=e.id;
 else
  if not coalesce((r->>'can_unpublish')::boolean,false) then raise exception 'Unpublish blocked: enrolled students or running attempts exist';end if;
  update public.exams set is_active=false where id=e.id;
 end if;
 insert into public.admin_audit_logs(admin_id,action,entity_type,entity_id,details)
 values(actor,case when p_publish then 'exam_published' else 'exam_unpublished' end,'exam',e.id,jsonb_build_object('previous_active',e.is_active,'active',p_publish,'engine_verified',p_publish and p_engine_verified,'readiness',r));
 return student_admin_private.exam_publication_report(e.id);
end $$;

revoke all on function student_admin_private.exam_publication_report(uuid) from public,anon;
revoke all on function student_admin_private.set_exam_publication(uuid,boolean,text,boolean) from public,anon;
grant execute on function student_admin_private.exam_publication_report(uuid) to authenticated;
grant execute on function student_admin_private.set_exam_publication(uuid,boolean,text,boolean) to authenticated;

create or replace function public.admin_exam_publication_report(p_exam_id uuid)
returns jsonb language sql security invoker set search_path='' as $$
 select student_admin_private.exam_publication_report(p_exam_id)
$$;
create or replace function public.admin_set_exam_publication(p_exam_id uuid,p_publish boolean,p_confirm_code text,p_engine_verified boolean)
returns jsonb language sql security invoker set search_path='' as $$
 select student_admin_private.set_exam_publication(p_exam_id,p_publish,p_confirm_code,p_engine_verified)
$$;
revoke all on function public.admin_exam_publication_report(uuid) from public,anon;
revoke all on function public.admin_set_exam_publication(uuid,boolean,text,boolean) from public,anon;
grant execute on function public.admin_exam_publication_report(uuid) to authenticated;
grant execute on function public.admin_set_exam_publication(uuid,boolean,text,boolean) to authenticated;

-- Keep privileged flags writable through checked RPCs, not browser table mutations.
revoke insert,update on public.exams from anon,authenticated;
grant insert(id,code,name,description,display_order),update(code,name,description,display_order) on public.exams to authenticated;
