-- Phase 4: admin-only academic structure, preserving legacy paper and subject IDs.
create table public.paper_rules (
 paper_id uuid primary key references public.papers(id) on delete cascade,
 question_count integer not null check(question_count>0),
 maximum_marks numeric(12,2) not null check(maximum_marks>0),
 marks_per_correct numeric(10,2) check(marks_per_correct>0),
 negative_marks numeric(10,2) check(negative_marks>=0),
 duration_minutes integer check(duration_minutes>0),
 timing_mode text not null default 'stage' check(timing_mode in ('stage','paper','section')),
 subject_mode text not null default 'all' check(subject_mode in ('all','one','multiple')),
 subject_count integer check(subject_count>0),
 has_sections boolean not null default false,
 check((subject_mode='multiple' and subject_count is not null and subject_count>=2) or (subject_mode<>'multiple' and subject_count is null)),
 check((marks_per_correct is null and negative_marks is null) or (marks_per_correct is not null and negative_marks is not null and maximum_marks=question_count*marks_per_correct)),
 check(timing_mode='stage' and duration_minutes is null or timing_mode<>'stage' and duration_minutes is not null),
 check(timing_mode<>'section' or has_sections)
);
create table public.paper_sections (
 id uuid primary key default gen_random_uuid(),
 paper_id uuid not null references public.papers(id) on delete cascade,
 name text not null check(char_length(trim(name)) between 1 and 120),
 display_order integer not null default 0 check(display_order>=0),
 question_count integer not null check(question_count>0),
 maximum_marks numeric(12,2) not null check(maximum_marks>0),
 marks_per_correct numeric(10,2) check(marks_per_correct>0),
 negative_marks numeric(10,2) check(negative_marks>=0),
 duration_minutes integer check(duration_minutes>0),
 is_compulsory boolean not null default true,
 unique(id,paper_id),
 check((marks_per_correct is null and negative_marks is null) or (marks_per_correct is not null and negative_marks is not null and maximum_marks=question_count*marks_per_correct))
);
create unique index paper_sections_name_uq on public.paper_sections(paper_id,lower(trim(name)));
create table public.subject_section_links (
 subject_id uuid primary key,
 section_id uuid not null,
 paper_id uuid not null,
 foreign key(section_id,paper_id) references public.paper_sections(id,paper_id) on delete cascade,
 foreign key(subject_id) references public.subjects(id) on delete cascade
);
create index subject_section_links_section on public.subject_section_links(section_id);
create function public.check_subject_section_paper() returns trigger language plpgsql set search_path='' as $$
begin
 if not exists(select 1 from public.subjects where id=new.subject_id and paper_id=new.paper_id) then raise exception 'Subject and section must belong to the same paper';end if;
 return new;
end;$$;
revoke all on function public.check_subject_section_paper() from public,anon,authenticated;
create trigger subject_section_parent before insert or update on public.subject_section_links for each row execute function public.check_subject_section_paper();
alter table public.paper_rules enable row level security;
alter table public.paper_sections enable row level security;
alter table public.subject_section_links enable row level security;
revoke all on public.paper_rules,public.paper_sections,public.subject_section_links from public,anon,authenticated;
grant select on public.paper_rules,public.paper_sections,public.subject_section_links to authenticated;
create policy paper_rules_admin_read on public.paper_rules for select to authenticated using ((select public.is_mockmaster_admin()));
create policy paper_sections_admin_read on public.paper_sections for select to authenticated using ((select public.is_mockmaster_admin()));
create policy subject_section_admin_read on public.subject_section_links for select to authenticated using ((select public.is_mockmaster_admin()));
insert into public.paper_rules(paper_id,question_count,maximum_marks,marks_per_correct,negative_marks,subject_mode)
select p.id,case p.code when 'PAPER_1' then 50 else 100 end,case p.code when 'PAPER_1' then 100 else 200 end,2,0,case p.code when 'PAPER_2' then 'one' else 'all' end
from public.papers p join public.exams e on e.id=p.exam_id where e.code='UGC_NET' and p.code in ('PAPER_1','PAPER_2');

-- Single transactional mutation endpoint; never changes live supported paper patterns.
create function public.admin_save_academic_item(p_kind text,p_id uuid,p_parent_id uuid,p_values jsonb)
returns uuid language plpgsql security definer set search_path='' as $$
declare e public.exams%rowtype; st public.exam_stages%rowtype; pa public.papers%rowtype; v_id uuid; v_name text; v_code text; v_section uuid; v_existing public.paper_rules%rowtype; v_has boolean; v_order integer; v_subject public.subjects%rowtype;
begin
 if auth.uid() is null or not public.is_mockmaster_admin() then raise exception 'Administrator access required' using errcode='42501';end if;
 if p_kind not in ('paper','section','subject') or p_values is null or jsonb_typeof(p_values)<>'object' then raise exception 'Invalid academic item';end if;
 v_name:=trim(coalesce(p_values->>'name',''));v_code:=nullif(trim(p_values->>'code'),'');v_order:=coalesce((p_values->>'display_order')::integer,0);
 if char_length(v_name) not between 1 and 120 or v_order<0 then raise exception 'Enter a name and non-negative display order';end if;
 if p_kind='paper' then
  select * into st from public.exam_stages where id=p_parent_id;
  if not found then raise exception 'Stage not found';end if;
 else
  select * into pa from public.papers where id=p_parent_id;
  if not found then raise exception 'Paper not found';end if;
  select * into st from public.exam_stages where id=pa.stage_id;
 end if;
 select * into e from public.exams where id=st.exam_id for update;
 if not found then raise exception 'Exam not found';end if;
 if p_kind in ('paper','section') and (e.engine_ready or e.is_active) then raise exception 'Existing supported paper and section rules are locked until pattern versioning is ready';end if;
 if p_kind='paper' then
  if v_code is null or char_length(v_code)>80 then raise exception 'Unique paper code is required';end if;
  v_has:=coalesce((p_values->>'has_sections')::boolean,false);
  if p_id is null then
   insert into public.papers(exam_id,stage_id,code,name,is_compulsory,display_order,description) values(e.id,st.id,v_code,v_name,coalesce((p_values->>'is_compulsory')::boolean,true),v_order,nullif(trim(p_values->>'description'),'')) returning id into v_id;
  else
   select * into pa from public.papers where id=p_id and stage_id=st.id for update;
   if not found then raise exception 'Paper not found in selected stage';end if;
   if pa.code<>v_code then raise exception 'Saved paper code cannot change';end if;
   if not v_has and exists(select 1 from public.paper_sections where paper_id=p_id) then raise exception 'Paper already has sections';end if;
   update public.papers set name=v_name,is_compulsory=coalesce((p_values->>'is_compulsory')::boolean,true),display_order=v_order,description=nullif(trim(p_values->>'description'),'') where id=p_id;
   v_id:=p_id;
  end if;
  insert into public.paper_rules(paper_id,question_count,maximum_marks,marks_per_correct,negative_marks,duration_minutes,timing_mode,subject_mode,subject_count,has_sections)
  values(v_id,(p_values->>'question_count')::integer,(p_values->>'maximum_marks')::numeric,(p_values->>'marks_per_correct')::numeric,(p_values->>'negative_marks')::numeric,(p_values->>'duration_minutes')::integer,coalesce(p_values->>'timing_mode','stage'),coalesce(p_values->>'subject_mode','all'),(p_values->>'subject_count')::integer,v_has)
  on conflict(paper_id) do update set question_count=excluded.question_count,maximum_marks=excluded.maximum_marks,marks_per_correct=excluded.marks_per_correct,negative_marks=excluded.negative_marks,duration_minutes=excluded.duration_minutes,timing_mode=excluded.timing_mode,subject_mode=excluded.subject_mode,subject_count=excluded.subject_count,has_sections=excluded.has_sections;
 elsif p_kind='section' then
  select * into v_existing from public.paper_rules where paper_id=pa.id;
  if not found or not v_existing.has_sections then raise exception 'Enable sections in paper rules first';end if;
  if p_id is null then
   insert into public.paper_sections(paper_id,name,display_order,question_count,maximum_marks,marks_per_correct,negative_marks,duration_minutes,is_compulsory) values(pa.id,v_name,v_order,(p_values->>'question_count')::integer,(p_values->>'maximum_marks')::numeric,(p_values->>'marks_per_correct')::numeric,(p_values->>'negative_marks')::numeric,(p_values->>'duration_minutes')::integer,coalesce((p_values->>'is_compulsory')::boolean,true)) returning id into v_id;
  else
   update public.paper_sections set name=v_name,display_order=v_order,question_count=(p_values->>'question_count')::integer,maximum_marks=(p_values->>'maximum_marks')::numeric,marks_per_correct=(p_values->>'marks_per_correct')::numeric,negative_marks=(p_values->>'negative_marks')::numeric,duration_minutes=(p_values->>'duration_minutes')::integer,is_compulsory=coalesce((p_values->>'is_compulsory')::boolean,true) where id=p_id and paper_id=pa.id returning id into v_id;
   if not found then raise exception 'Section not found in selected paper';end if;
  end if;
 else
  v_section:=nullif(p_values->>'section_id','')::uuid;
  if v_section is not null and (e.engine_ready or e.is_active) then raise exception 'Section mapping is locked for supported exams';end if;
  if v_section is not null and not exists(select 1 from public.paper_sections where id=v_section and paper_id=pa.id) then raise exception 'Section does not belong to selected paper';end if;
  if p_id is null then
   insert into public.subjects(exam_id,paper_id,code,name,description,display_order) values(e.id,pa.id,v_code,v_name,nullif(trim(p_values->>'description'),''),v_order) returning id into v_id;
  else
   select * into v_subject from public.subjects where id=p_id and paper_id=pa.id for update;
   if not found then raise exception 'Subject not found in selected paper';end if;
   if v_subject.code is distinct from v_code then raise exception 'Saved subject code cannot change';end if;
   update public.subjects set name=v_name,description=nullif(trim(p_values->>'description'),''),display_order=v_order where id=p_id;
   v_id:=p_id;
  end if;
  if not e.engine_ready and not e.is_active then
   if v_section is null then delete from public.subject_section_links where subject_id=v_id;
   else insert into public.subject_section_links(subject_id,section_id,paper_id) values(v_id,v_section,pa.id) on conflict(subject_id) do update set section_id=excluded.section_id,paper_id=excluded.paper_id;end if;
  end if;
 end if;
 insert into public.admin_audit_logs(admin_id,action,entity_type,entity_id,details) values(auth.uid(),'save_academic_item',p_kind,v_id,jsonb_build_object('exam_id',e.id,'stage_id',st.id,'name',v_name));
 return v_id;
end;$$;
revoke all on function public.admin_save_academic_item(text,uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.admin_save_academic_item(text,uuid,uuid,jsonb) to authenticated;

-- Authoritative allocation diagnostic. Optional paths must be selected explicitly.
create function public.admin_validate_academic_stage(p_stage_id uuid,p_optional_papers uuid[] default '{}',p_optional_sections uuid[] default '{}')
returns jsonb language plpgsql security invoker set search_path='' as $$
declare st public.exam_stages%rowtype; pa record; q bigint:=0; m numeric:=0; t bigint:=0; sq bigint; sm numeric; stime bigint; n bigint; issues text[]:='{}'; v_optional boolean:=false;
begin
 if auth.uid() is null or not public.is_mockmaster_admin() then raise exception 'Administrator access required' using errcode='42501';end if;
 select * into st from public.exam_stages where id=p_stage_id;
 if not found then raise exception 'Stage not found';end if;
 if st.total_questions is null then issues:=array_append(issues,'Stage pattern is not configured');end if;
 if exists(select 1 from unnest(coalesce(p_optional_papers,'{}')) x where not exists(select 1 from public.papers where id=x and stage_id=st.id and is_active and not is_compulsory)) then raise exception 'Invalid optional paper selection';end if;
 if exists(select 1 from unnest(coalesce(p_optional_sections,'{}')) x where not exists(select 1 from public.paper_sections s join public.papers p on p.id=s.paper_id where s.id=x and p.stage_id=st.id and p.is_active and (p.is_compulsory or p.id=any(p_optional_papers)) and not s.is_compulsory)) then raise exception 'Invalid optional section selection';end if;
 for pa in select p.id,p.name,p.is_compulsory,r.* from public.papers p left join public.paper_rules r on r.paper_id=p.id where p.stage_id=st.id and p.is_active loop
  if not pa.is_compulsory then v_optional:=true;if not(pa.id=any(coalesce(p_optional_papers,'{}'))) then continue;end if;end if;
  if pa.paper_id is null then issues:=array_append(issues,pa.name||': rules missing');continue;end if;
  q:=q+pa.question_count;m:=m+pa.maximum_marks;t:=t+coalesce(pa.duration_minutes,0);
  select count(*) into n from public.subjects where paper_id=pa.id and is_active;
  if n<(case when pa.subject_mode='multiple' then pa.subject_count else 1 end) then issues:=array_append(issues,pa.name||': add eligible subjects');end if;
  if st.timing_mode='per_paper' and pa.duration_minutes is null then issues:=array_append(issues,pa.name||': duration required');end if;
  if st.marking_mode='uniform' and (pa.maximum_marks<>pa.question_count*st.marks_per_correct or (pa.marks_per_correct is not null and (pa.marks_per_correct<>st.marks_per_correct or pa.negative_marks<>st.negative_marks_per_incorrect))) then issues:=array_append(issues,pa.name||': marking differs from stage');end if;
  if pa.has_sections then
   if exists(select 1 from public.paper_sections where paper_id=pa.id and not is_compulsory) then v_optional:=true;end if;
   select coalesce(sum(question_count),0),coalesce(sum(maximum_marks),0),coalesce(sum(duration_minutes),0),count(*) into sq,sm,stime,n from public.paper_sections where paper_id=pa.id and (is_compulsory or id=any(coalesce(p_optional_sections,'{}')));
   if n=0 or sq<>pa.question_count or sm<>pa.maximum_marks then issues:=array_append(issues,pa.name||': section question/mark totals do not match');end if;
   if pa.timing_mode='section' and (stime<>pa.duration_minutes or exists(select 1 from public.paper_sections where paper_id=pa.id and (is_compulsory or id=any(coalesce(p_optional_sections,'{}'))) and duration_minutes is null)) then issues:=array_append(issues,pa.name||': sectional time does not match');end if;
   if exists(select 1 from public.paper_sections s where s.paper_id=pa.id and (s.is_compulsory or s.id=any(coalesce(p_optional_sections,'{}'))) and (
    (coalesce(case when st.marking_mode='uniform' then st.marks_per_correct else pa.marks_per_correct end,s.marks_per_correct) is null)
    or s.maximum_marks<>s.question_count*coalesce(case when st.marking_mode='uniform' then st.marks_per_correct else pa.marks_per_correct end,s.marks_per_correct)
    or (s.marks_per_correct is not null and s.marks_per_correct<>coalesce(case when st.marking_mode='uniform' then st.marks_per_correct else pa.marks_per_correct end,s.marks_per_correct))
    or (s.negative_marks is not null and s.negative_marks<>coalesce(case when st.marking_mode='uniform' then st.negative_marks_per_incorrect else pa.negative_marks end,s.negative_marks))
   )) then issues:=array_append(issues,pa.name||': section marking rules missing or inconsistent');end if;
  elsif st.marking_mode='paper_specific' and pa.marks_per_correct is null then issues:=array_append(issues,pa.name||': configure paper marking');end if;
 end loop;
 if q is distinct from st.total_questions::bigint then issues:=array_append(issues,'Stage question allocation does not match');end if;
 if m is distinct from st.total_marks then issues:=array_append(issues,'Stage mark allocation does not match');end if;
 if st.timing_mode='per_paper' and t is distinct from st.duration_minutes::bigint or st.timing_mode='combined' and t>st.duration_minutes then issues:=array_append(issues,'Stage time allocation does not match');end if;
 return jsonb_build_object('questions',q,'marks',m,'minutes',t,'expected_questions',st.total_questions,'expected_marks',st.total_marks,'expected_minutes',st.duration_minutes,'matches',cardinality(issues)=0,'optional_path',v_optional,'issues',to_jsonb(issues));
end;$$;
revoke all on function public.admin_validate_academic_stage(uuid,uuid[],uuid[]) from public,anon,authenticated;
grant execute on function public.admin_validate_academic_stage(uuid,uuid[],uuid[]) to authenticated;
