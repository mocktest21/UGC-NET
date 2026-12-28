-- Stage-aware exam foundation. Preserve legacy exam IDs and paper IDs.
create table public.exam_stages (
 id uuid primary key default gen_random_uuid(),
 exam_id uuid not null references public.exams(id) on delete cascade,
 name text not null check (char_length(trim(name)) between 1 and 80),
 display_order integer not null check(display_order>=1),
 total_questions integer check(total_questions>0),
 total_marks numeric(12,2) check(total_marks>0),
 duration_minutes integer check(duration_minutes>0),
 timing_mode text check(timing_mode in ('combined','per_paper')),
 marking_mode text check(marking_mode in ('uniform','paper_specific')),
 marks_per_correct numeric(10,2) check(marks_per_correct>0),
 negative_marks_per_incorrect numeric(10,2) check(negative_marks_per_incorrect>=0),
 unique(id,exam_id),
 unique(exam_id,display_order) deferrable initially deferred,
 constraint stage_complete_pattern check (
  (total_questions is null and total_marks is null and duration_minutes is null and timing_mode is null and marking_mode is null and marks_per_correct is null and negative_marks_per_incorrect is null)
  or (total_questions is not null and total_marks is not null and duration_minutes is not null and timing_mode is not null and marking_mode is not null and
   ((marking_mode='uniform' and marks_per_correct is not null and negative_marks_per_incorrect is not null and total_marks=total_questions*marks_per_correct)
   or (marking_mode='paper_specific' and marks_per_correct is null and negative_marks_per_incorrect is null))))
);
create unique index exam_stages_unique_name on public.exam_stages(exam_id,lower(trim(name)));
alter table public.exam_stages enable row level security;
revoke all on public.exam_stages from public,anon,authenticated;
grant select on public.exam_stages to authenticated;
create policy exam_stages_admin_read on public.exam_stages for select to authenticated using ((select public.is_mockmaster_admin()));
insert into public.exam_stages(exam_id,name,display_order,total_questions,total_marks,duration_minutes,timing_mode,marking_mode,marks_per_correct,negative_marks_per_incorrect)
select e.id,'Single Stage',1,c.total_questions,c.total_marks,c.duration_minutes,c.timing_mode,c.marking_mode,c.marks_per_correct,c.negative_marks_per_incorrect
from public.exams e left join public.exam_configurations c on c.exam_id=e.id;

create function public.create_default_exam_stage() returns trigger language plpgsql security definer set search_path='' as $$
begin insert into public.exam_stages(exam_id,name,display_order) values(new.id,'Single Stage',1); return new; end; $$;
revoke all on function public.create_default_exam_stage() from public,anon,authenticated;
create trigger exams_default_stage after insert on public.exams for each row execute function public.create_default_exam_stage();

alter table public.papers add column stage_id uuid;
update public.papers p set stage_id=s.id from public.exam_stages s where s.exam_id=p.exam_id;
alter table public.papers alter column stage_id set not null;
alter table public.papers add constraint papers_stage_exam_fk foreign key(stage_id,exam_id) references public.exam_stages(id,exam_id) on delete restrict;
create index papers_stage_idx on public.papers(stage_id);
-- Old single-stage clients keep working. Ambiguous multi-stage writes must be explicit.
create function public.assign_paper_stage() returns trigger language plpgsql set search_path='' as $$
declare n bigint; v uuid;
begin
 if tg_op='UPDATE' then
  if new.stage_id is distinct from old.stage_id or new.exam_id is distinct from old.exam_id then raise exception 'Paper stage and examination cannot be reassigned'; end if;
 end if;
 if new.stage_id is null then
  select count(*),(array_agg(id))[1] into n,v from public.exam_stages where exam_id=new.exam_id;
  if n<>1 then raise exception 'Select an examination stage for this paper'; end if;
  new.stage_id:=v;
 end if;
 return new;
end;$$;
revoke all on function public.assign_paper_stage() from public,anon,authenticated;
create trigger papers_assign_stage before insert or update of stage_id,exam_id on public.papers for each row execute function public.assign_paper_stage();

-- Keep the old exam-level pattern for single-stage compatibility only.
create function public.sync_legacy_exam_pattern() returns trigger language plpgsql security definer set search_path='' as $$
declare n bigint;
begin
 select count(*) into n from public.exam_stages where exam_id=new.exam_id;
 if n>1 and new.total_questions is not null then raise exception 'Configure patterns per stage for multi-stage examinations'; end if;
 if n=1 then update public.exam_stages set total_questions=new.total_questions,total_marks=new.total_marks,duration_minutes=new.duration_minutes,timing_mode=new.timing_mode,marking_mode=new.marking_mode,marks_per_correct=new.marks_per_correct,negative_marks_per_incorrect=new.negative_marks_per_incorrect where exam_id=new.exam_id; end if;
 return new;
end;$$;
revoke all on function public.sync_legacy_exam_pattern() from public,anon,authenticated;
create trigger exam_configurations_sync_stage after insert or update of total_questions,total_marks,duration_minutes,timing_mode,marking_mode,marks_per_correct,negative_marks_per_incorrect on public.exam_configurations for each row execute function public.sync_legacy_exam_pattern();

create function public.admin_save_exam_stages(p_exam_id uuid,p_details jsonb,p_stages jsonb)
returns uuid language plpgsql security definer set search_path='' as $$
declare v_exam uuid; v_old public.exams%rowtype; v_stage uuid; v_default uuid; v_item jsonb; v_pattern jsonb; v_name text; v_i integer:=0; v_count integer; v_existing integer; v_ids uuid[]:='{}'; v_names text[]:='{}';
begin
 if auth.uid() is null or not public.is_mockmaster_admin() then raise exception 'Administrator access required' using errcode='42501'; end if;
 if p_stages is null or jsonb_typeof(p_stages)<>'array' then raise exception 'Provide at least one stage'; end if;
 v_count:=jsonb_array_length(p_stages);
 if v_count not between 1 and 20 then raise exception 'Provide between 1 and 20 stages'; end if;
 if p_exam_id is not null then
  select * into v_old from public.exams where id=p_exam_id for update;
  if not found then raise exception 'Examination not found'; end if;
  if v_old.engine_ready then
   -- Supported exam metadata only; stage layout and patterns are locked until versioning.
   raise exception 'Supported exam stages and patterns are locked; use basic details editing';
  end if;
 end if;
 v_exam:=public.admin_save_exam_configuration(p_exam_id,p_details,null);
 select count(*),(array_agg(id order by display_order))[1] into v_existing,v_default from public.exam_stages where exam_id=v_exam;
 if v_count<v_existing then raise exception 'Saved stages cannot be removed'; end if;
 for v_item in select value from jsonb_array_elements(p_stages) loop
  v_i:=v_i+1;
  v_name:=trim(coalesce(v_item->>'name',''));
  if char_length(v_name) not between 1 and 80 or lower(v_name)=any(v_names) then raise exception 'Stage names must be unique and non-empty (maximum 80 characters)'; end if;
  v_names:=array_append(v_names,lower(v_name));
  v_stage:=nullif(v_item->>'id','')::uuid;
  if v_stage is null and p_exam_id is null and v_i=1 then v_stage:=v_default; end if;
  if v_stage is not null then
   if v_stage=any(v_ids) or not exists(select 1 from public.exam_stages where id=v_stage and exam_id=v_exam) then raise exception 'Invalid or repeated stage ID'; end if;
   update public.exam_stages set name=v_name,display_order=v_i where id=v_stage;
  else
   insert into public.exam_stages(exam_id,name,display_order) values(v_exam,v_name,v_i) returning id into v_stage;
  end if;
  v_ids:=array_append(v_ids,v_stage);
  v_pattern:=v_item->'pattern';
  if v_pattern is not null and v_pattern<>'null'::jsonb then
   if jsonb_typeof(v_pattern)<>'object' or not(v_pattern ?& array['total_questions','total_marks','duration_minutes','timing_mode','marking_mode']) or coalesce(v_pattern->>'total_questions','')='' or coalesce(v_pattern->>'total_marks','')='' or coalesce(v_pattern->>'duration_minutes','')='' or coalesce(v_pattern->>'timing_mode','')='' or coalesce(v_pattern->>'marking_mode','')='' then raise exception 'Incomplete stage pattern'; end if;
   update public.exam_stages set total_questions=(v_pattern->>'total_questions')::integer,total_marks=(v_pattern->>'total_marks')::numeric,duration_minutes=(v_pattern->>'duration_minutes')::integer,timing_mode=v_pattern->>'timing_mode',marking_mode=v_pattern->>'marking_mode',marks_per_correct=(v_pattern->>'marks_per_correct')::numeric,negative_marks_per_incorrect=(v_pattern->>'negative_marks_per_incorrect')::numeric where id=v_stage;
  end if;
 end loop;
 if exists(select 1 from public.exam_stages where exam_id=v_exam and not(id=any(v_ids))) then raise exception 'Saved stages cannot be removed'; end if;
 if v_count=1 then
  update public.exam_configurations c set total_questions=s.total_questions,total_marks=s.total_marks,duration_minutes=s.duration_minutes,timing_mode=s.timing_mode,marking_mode=s.marking_mode,marks_per_correct=s.marks_per_correct,negative_marks_per_incorrect=s.negative_marks_per_incorrect,updated_at=now(),updated_by=auth.uid() from public.exam_stages s where s.exam_id=v_exam and c.exam_id=v_exam;
 else
  update public.exam_configurations set total_questions=null,total_marks=null,duration_minutes=null,timing_mode=null,marking_mode=null,marks_per_correct=null,negative_marks_per_incorrect=null,updated_at=now(),updated_by=auth.uid() where exam_id=v_exam;
 end if;
 insert into public.admin_audit_logs(admin_id,action,entity_type,entity_id,details) values(auth.uid(),'save_exam_stages','exam',v_exam,jsonb_build_object('stage_count',v_count,'stage_ids',to_jsonb(v_ids)));
 return v_exam;
end;$$;
revoke all on function public.admin_save_exam_stages(uuid,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.admin_save_exam_stages(uuid,jsonb,jsonb) to authenticated;
