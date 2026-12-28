-- Exam creation/configuration foundation. No student-facing changes.
alter table public.exams add column if not exists engine_ready boolean not null default false;
-- Preserve the currently supported legacy exam; all future exams begin as drafts.
update public.exams set engine_ready=true where code='UGC_NET';
alter table public.exams alter column is_active set default false;
alter table public.exams add constraint exams_active_requires_engine_ready check (not is_active or engine_ready);

create table public.exam_configurations (
 exam_id uuid primary key references public.exams(id) on delete cascade,
 short_name text check (char_length(short_name) between 1 and 80),
 conducting_authority text check (char_length(conducting_authority) between 1 and 160),
 official_website text check (official_website ~ '^https://[^[:space:]]+$' and char_length(official_website)<=500),
 total_questions integer check (total_questions>0),
 total_marks numeric(12,2) check (total_marks>0),
 duration_minutes integer check (duration_minutes>0),
 timing_mode text check (timing_mode in ('combined','per_paper')),
 marking_mode text check (marking_mode in ('uniform','paper_specific')),
 marks_per_correct numeric(10,2) check (marks_per_correct>0),
 negative_marks_per_incorrect numeric(10,2) check (negative_marks_per_incorrect>=0),
 updated_at timestamptz not null default now(),
 updated_by uuid references auth.users(id) on delete set null,
 constraint exam_configuration_complete_pattern check (
  (total_questions is null and total_marks is null and duration_minutes is null and timing_mode is null and marking_mode is null and marks_per_correct is null and negative_marks_per_incorrect is null)
  or (total_questions is not null and total_marks is not null and duration_minutes is not null and timing_mode is not null and marking_mode is not null
   and ((marking_mode='uniform' and marks_per_correct is not null and negative_marks_per_incorrect is not null and total_marks=total_questions*marks_per_correct)
    or (marking_mode='paper_specific' and marks_per_correct is null and negative_marks_per_incorrect is null))))
);
alter table public.exam_configurations enable row level security;
revoke all on public.exam_configurations from public, anon, authenticated;
grant select on public.exam_configurations to authenticated;
create policy exam_configuration_admin_read on public.exam_configurations for select to authenticated using ((select public.is_mockmaster_admin()));
-- Seed the existing application pattern, not a live official examination bulletin.
insert into public.exam_configurations(exam_id,short_name,conducting_authority,total_questions,total_marks,duration_minutes,timing_mode,marking_mode,marks_per_correct,negative_marks_per_incorrect)
select id,'UGC NET','National Testing Agency',150,300,180,'combined','uniform',2,0 from public.exams where code='UGC_NET'
on conflict(exam_id) do nothing;

-- Privileged write is intentionally isolated here so audit logs cannot be fabricated
-- through a new direct write grant. Authenticate and check the existing server role.
create function public.admin_save_exam_configuration(p_exam_id uuid, p_details jsonb, p_pattern jsonb default null)
returns uuid
language plpgsql security definer set search_path=''
as $$
declare
 v_id uuid;
 v_code text:=upper(trim(coalesce(p_details->>'code','')));
 v_name text:=trim(coalesce(p_details->>'name',''));
 v_existing public.exams%rowtype;
 v_pattern public.exam_configurations%rowtype;
begin
 if auth.uid() is null or not public.is_mockmaster_admin() then raise exception 'Administrator access required' using errcode='42501'; end if;
 if p_details is null or jsonb_typeof(p_details)<>'object' then raise exception 'Exam details must be an object'; end if;
 if v_code !~ '^[A-Z0-9][A-Z0-9_]{1,39}$' then raise exception 'Exam code must contain 2–40 uppercase letters, digits or underscores'; end if;
 if char_length(v_name) not between 1 and 160 then raise exception 'Exam name is required (maximum 160 characters)'; end if;
 if char_length(coalesce(p_details->>'description',''))>4000 then raise exception 'Description exceeds 4000 characters'; end if;
 if p_exam_id is null then
  if exists(select 1 from public.exams where upper(code)=v_code) then raise exception 'Exam code already exists'; end if;
  insert into public.exams(code,name,description,is_active,engine_ready)
   values(v_code,v_name,nullif(trim(p_details->>'description'),''),false,false) returning id into v_id;
 else
  select * into v_existing from public.exams where id=p_exam_id for update;
  if not found then raise exception 'Examination not found'; end if;
  if v_existing.code<>v_code then raise exception 'Exam code cannot be changed'; end if;
  update public.exams set name=v_name,description=nullif(trim(p_details->>'description'),'') where id=p_exam_id;
  v_id:=p_exam_id;
 end if;
 insert into public.exam_configurations(exam_id,short_name,conducting_authority,official_website,updated_by)
 values(v_id,nullif(trim(p_details->>'short_name'),''),nullif(trim(p_details->>'conducting_authority'),''),nullif(trim(p_details->>'official_website'),''),auth.uid())
 on conflict(exam_id) do update set short_name=excluded.short_name,conducting_authority=excluded.conducting_authority,official_website=excluded.official_website,updated_at=now(),updated_by=excluded.updated_by;
 if p_pattern is not null and p_pattern<>'{}'::jsonb then
  if jsonb_typeof(p_pattern)<>'object' or not (p_pattern ?& array['total_questions','total_marks','duration_minutes','timing_mode','marking_mode']) then raise exception 'Complete examination pattern is required'; end if;
  -- A supported live exam cannot have its pattern changed until versioning
  -- and engine integration are implemented. Basic metadata remains editable.
  select * into v_pattern from public.exam_configurations where exam_id=v_id;
  if p_exam_id is not null and v_existing.engine_ready and v_pattern.total_questions is not null then
   if row(v_pattern.total_questions,v_pattern.total_marks,v_pattern.duration_minutes,v_pattern.timing_mode,v_pattern.marking_mode,v_pattern.marks_per_correct,v_pattern.negative_marks_per_incorrect)
    is distinct from row((p_pattern->>'total_questions')::integer,(p_pattern->>'total_marks')::numeric,(p_pattern->>'duration_minutes')::integer,p_pattern->>'timing_mode',p_pattern->>'marking_mode',(p_pattern->>'marks_per_correct')::numeric,(p_pattern->>'negative_marks_per_incorrect')::numeric)
   then raise exception 'Existing supported exam pattern is locked until pattern versioning is available'; end if;
  end if;
  update public.exam_configurations set total_questions=(p_pattern->>'total_questions')::integer,total_marks=(p_pattern->>'total_marks')::numeric,duration_minutes=(p_pattern->>'duration_minutes')::integer,timing_mode=p_pattern->>'timing_mode',marking_mode=p_pattern->>'marking_mode',marks_per_correct=(p_pattern->>'marks_per_correct')::numeric,negative_marks_per_incorrect=(p_pattern->>'negative_marks_per_incorrect')::numeric,updated_at=now(),updated_by=auth.uid() where exam_id=v_id;
  if not exists(select 1 from public.exam_configurations where exam_id=v_id and total_questions is not null) then raise exception 'Invalid examination pattern'; end if;
 end if;
 insert into public.admin_audit_logs(admin_id,action,entity_type,entity_id,details)
 values(auth.uid(),case when p_exam_id is null then 'create_exam_draft' else 'update_exam_configuration' end,'exam',v_id,jsonb_build_object('code',v_code,'pattern_supplied',p_pattern is not null and p_pattern<>'{}'::jsonb));
 return v_id;
end;
$$;
revoke all on function public.admin_save_exam_configuration(uuid,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.admin_save_exam_configuration(uuid,jsonb,jsonb) to authenticated;
