-- Phase 6: exam cycles, scoped schedules and immutable revision history.
create table public.exam_cycles(
 id uuid primary key default gen_random_uuid(),
 exam_id uuid not null references public.exams(id) on delete restrict,
 name text not null check(char_length(trim(name)) between 1 and 100),
 scheduling_method text not null check(scheduling_method in ('common','stage','subject','stage_subject')),
 lifecycle text not null default 'upcoming' check(lifecycle in ('upcoming','completed','archived')),
 expected_month date check(expected_month is null or extract(day from expected_month)=1),
 official_url text check(official_url is null or (official_url ~ '^https://[^[:space:]]+$' and char_length(official_url)<=500)),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create unique index exam_cycles_name_uq on public.exam_cycles(exam_id,lower(trim(name)));
create table public.exam_cycle_schedules(
 id uuid primary key default gen_random_uuid(),
 cycle_id uuid not null references public.exam_cycles(id) on delete restrict,
 scope_key text not null,
 stage_id uuid references public.exam_stages(id) on delete restrict,
 subject_id uuid references public.subjects(id) on delete restrict,
 status text not null check(status in ('awaited','tentative','confirmed','postponed','completed')),
 start_date date,
 end_date date,
 official_url text check(official_url is null or (official_url ~ '^https://[^[:space:]]+$' and char_length(official_url)<=500)),
 updated_at timestamptz not null default now(),
 updated_by uuid references auth.users(id) on delete set null,
 unique(cycle_id,scope_key),
 check(end_date is null or (start_date is not null and end_date>=start_date)),
 check((status in ('tentative','confirmed') and start_date is not null) or (status in ('awaited','postponed') and start_date is null and end_date is null) or status='completed')
);
create table public.exam_schedule_history(
 id bigint generated always as identity primary key,
 cycle_id uuid not null references public.exam_cycles(id) on delete restrict,
 schedule_id uuid not null references public.exam_cycle_schedules(id) on delete restrict,
 previous_values jsonb,
 new_values jsonb not null,
 reason text,
 changed_at timestamptz not null default now(),
 changed_by uuid references auth.users(id) on delete set null
);
create index exam_schedule_history_cycle on public.exam_schedule_history(cycle_id,changed_at desc);
alter table public.exam_cycles enable row level security;
alter table public.exam_cycle_schedules enable row level security;
alter table public.exam_schedule_history enable row level security;
revoke all on public.exam_cycles,public.exam_cycle_schedules,public.exam_schedule_history from public,anon,authenticated;
grant select on public.exam_cycles,public.exam_cycle_schedules,public.exam_schedule_history to authenticated;
create policy exam_cycles_admin_read on public.exam_cycles for select to authenticated using ((select public.is_mockmaster_admin()));
create policy exam_cycle_schedules_admin_read on public.exam_cycle_schedules for select to authenticated using ((select public.is_mockmaster_admin()));
create policy exam_schedule_history_admin_read on public.exam_schedule_history for select to authenticated using ((select public.is_mockmaster_admin()));

-- Preserve legacy labels and dates. Do not convert the old global/provisional date into a confirmed schedule.
insert into public.exam_cycles(exam_id,name,scheduling_method)
select distinct exam_id,cycle,'subject' from (
 select s.exam_id,sc.exam_cycle as cycle from public.subject_exam_schedules sc join public.subjects s on s.id=sc.subject_id
 union
 select exam_id,target_exam_cycle from public.student_exam_preferences where target_exam_cycle is not null and trim(target_exam_cycle)<>''
 union
 select e.id,g.exam_cycle from public.exam_schedule_settings g cross join public.exams e where e.code='UGC_NET'
) x where char_length(trim(cycle)) between 1 and 100;
insert into public.exam_cycle_schedules(cycle_id,scope_key,subject_id,status,start_date,updated_at,updated_by)
select c.id,'subject:'||s.id,s.id,'confirmed',sc.exam_date,sc.updated_at,sc.updated_by
from public.subject_exam_schedules sc join public.subjects s on s.id=sc.subject_id
join public.exam_cycles c on c.exam_id=s.exam_id and c.name=sc.exam_cycle;
insert into public.exam_schedule_history(cycle_id,schedule_id,new_values,reason,changed_at,changed_by)
select cycle_id,id,to_jsonb(s)-'updated_by','Migrated legacy admin-recorded subject date; not independently verified',updated_at,updated_by from public.exam_cycle_schedules s;

create function public.admin_save_exam_cycle(p_exam_id uuid,p_cycle_id uuid,p_values jsonb)
returns uuid language plpgsql security definer set search_path='' as $$
declare c public.exam_cycles%rowtype; v_id uuid; v_name text; v_method text; v_life text; v_month date; v_url text;
begin
 if auth.uid() is null or not public.is_mockmaster_admin() then raise exception 'Administrator access required' using errcode='42501';end if;
 perform 1 from public.exams where id=p_exam_id for update;
 if not found then raise exception 'Exam not found';end if;
 v_name:=trim(coalesce(p_values->>'name',''));v_method:=p_values->>'scheduling_method';v_life:=coalesce(p_values->>'lifecycle','upcoming');v_month:=nullif(p_values->>'expected_month','')::date;v_url:=nullif(trim(p_values->>'official_url'),'');
 if char_length(v_name) not between 1 and 100 then raise exception 'Enter a cycle name';end if;
 if p_cycle_id is null then
  insert into public.exam_cycles(exam_id,name,scheduling_method,lifecycle,expected_month,official_url) values(p_exam_id,v_name,v_method,v_life,v_month,v_url) returning id into v_id;
 else
  select * into c from public.exam_cycles where id=p_cycle_id and exam_id=p_exam_id for update;
  if not found then raise exception 'Cycle not in selected exam';end if;
  if c.name<>v_name then raise exception 'Saved cycle name cannot change because student preferences reference it';end if;
  if c.scheduling_method<>v_method and exists(select 1 from public.exam_cycle_schedules where cycle_id=c.id) then raise exception 'Scheduling method is locked after schedules are saved';end if;
  update public.exam_cycles set scheduling_method=v_method,lifecycle=v_life,expected_month=v_month,official_url=v_url,updated_at=now() where id=c.id;
  v_id:=c.id;
 end if;
 insert into public.admin_audit_logs(admin_id,action,entity_type,entity_id,details) values(auth.uid(),'save_exam_cycle','exam_cycle',v_id,jsonb_build_object('exam_id',p_exam_id,'name',v_name,'lifecycle',v_life));
 return v_id;
end;$$;
revoke all on function public.admin_save_exam_cycle(uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.admin_save_exam_cycle(uuid,uuid,jsonb) to authenticated;

create function public.admin_save_cycle_schedules(p_cycle_id uuid,p_rows jsonb,p_apply boolean default false)
returns jsonb language plpgsql security definer set search_path='' as $$
declare c public.exam_cycles%rowtype; r jsonb; v_row int:=0; v_errors int:=0; v_results jsonb:='[]'; v_plan jsonb:='[]'; v_seen text[]:='{}'; v_key text; v_stage uuid; v_subject uuid; v_status text; v_start date; v_end date; v_url text; v_reason text; v_msg text; old_s public.exam_cycle_schedules%rowtype; new_s public.exam_cycle_schedules%rowtype; v_old jsonb; v_saved int:=0;
begin
 if auth.uid() is null or not public.is_mockmaster_admin() then raise exception 'Administrator access required' using errcode='42501';end if;
 select * into c from public.exam_cycles where id=p_cycle_id for update;
 if not found then raise exception 'Cycle not found';end if;
 if c.lifecycle='archived' then raise exception 'Archived cycle is read-only';end if;
 if p_rows is null or jsonb_typeof(p_rows)<>'array' then raise exception 'Provide schedule rows';end if;
 if jsonb_array_length(p_rows) not between 1 and 2000 then raise exception 'Provide 1 to 2000 schedule rows';end if;
 for r in select value from jsonb_array_elements(p_rows) loop
  v_row:=v_row+1;v_msg:=null;
  begin
   v_stage:=nullif(r->>'stage_id','')::uuid;v_subject:=nullif(r->>'subject_id','')::uuid;v_status:=r->>'status';v_start:=nullif(r->>'start_date','')::date;v_end:=nullif(r->>'end_date','')::date;v_url:=nullif(trim(r->>'official_url'),'');v_reason:=nullif(trim(r->>'reason'),'');
   if v_status is null or v_status not in ('awaited','tentative','confirmed','postponed','completed') then raise exception 'Invalid date status';end if;
   if v_status in ('tentative','confirmed') and v_start is null then raise exception 'Start date required';end if;
   if v_status in ('awaited','postponed') and (v_start is not null or v_end is not null) then raise exception 'Awaited/postponed dates must be blank';end if;
   if v_end is not null and (v_start is null or v_end<v_start) then raise exception 'End date must not precede start date';end if;
   if v_url is not null and (v_url !~ '^https://[^[:space:]]+$' or char_length(v_url)>500) then raise exception 'Invalid HTTPS notification link';end if;
   if char_length(coalesce(v_reason,''))>1000 then raise exception 'Revision reason too long';end if;
   if c.scheduling_method='common' then
    if v_stage is not null or v_subject is not null then raise exception 'Common schedule has no stage or subject';end if;v_key:='common';
   elsif c.scheduling_method='stage' then
    if v_stage is null or v_subject is not null then raise exception 'Select a stage only';end if;v_key:='stage:'||v_stage;
   elsif c.scheduling_method='subject' then
    if v_subject is null or v_stage is not null then raise exception 'Select a subject only';end if;v_key:='subject:'||v_subject;
   else
    if v_stage is null or v_subject is null then raise exception 'Select stage and subject';end if;v_key:='stage_subject:'||v_stage||':'||v_subject;
   end if;
   if v_stage is not null and not exists(select 1 from public.exam_stages where id=v_stage and exam_id=c.exam_id) then raise exception 'Stage belongs to another exam';end if;
   if v_subject is not null and not exists(select 1 from public.subjects s join public.papers p on p.id=s.paper_id where s.id=v_subject and s.exam_id=c.exam_id and (v_stage is null or p.stage_id=v_stage)) then raise exception 'Subject does not belong to selected exam/stage';end if;
   if v_key=any(v_seen) then raise exception 'Duplicate schedule scope in workbook';end if;
   v_seen:=array_append(v_seen,v_key);
   v_plan:=v_plan||jsonb_build_array(jsonb_build_object('scope_key',v_key,'stage_id',v_stage,'subject_id',v_subject,'status',v_status,'start_date',v_start,'end_date',v_end,'official_url',v_url,'reason',v_reason));
  exception when others then v_errors:=v_errors+1;v_msg:=sqlerrm;
  end;
  v_results:=v_results||jsonb_build_array(jsonb_build_object('row',v_row,'status',case when v_msg is null then 'Valid' else 'Conflict' end,'message',v_msg));
 end loop;
 if p_apply then
  if v_errors>0 then raise exception 'Import blocked: % invalid rows',v_errors;end if;
  for r in select value from jsonb_array_elements(v_plan) loop
   select * into old_s from public.exam_cycle_schedules where cycle_id=c.id and scope_key=r->>'scope_key';
   v_old:=case when found then to_jsonb(old_s)-'updated_by' else null end;
   insert into public.exam_cycle_schedules(cycle_id,scope_key,stage_id,subject_id,status,start_date,end_date,official_url,updated_by)
   values(c.id,r->>'scope_key',(r->>'stage_id')::uuid,(r->>'subject_id')::uuid,r->>'status',(r->>'start_date')::date,(r->>'end_date')::date,r->>'official_url',auth.uid())
   on conflict(cycle_id,scope_key) do update set status=excluded.status,start_date=excluded.start_date,end_date=excluded.end_date,official_url=excluded.official_url,updated_at=now(),updated_by=auth.uid()
   returning * into new_s;
   insert into public.exam_schedule_history(cycle_id,schedule_id,previous_values,new_values,reason,changed_by) values(c.id,new_s.id,v_old,to_jsonb(new_s)-'updated_by',r->>'reason',auth.uid());
   v_saved:=v_saved+1;
  end loop;
  insert into public.admin_audit_logs(admin_id,action,entity_type,entity_id,details) values(auth.uid(),'save_cycle_schedules','exam_cycle',c.id,jsonb_build_object('count',v_saved));
 end if;
 return jsonb_build_object('rows',v_results,'errors',v_errors,'saved',v_saved);
end;$$;
revoke all on function public.admin_save_cycle_schedules(uuid,jsonb,boolean) from public,anon,authenticated;
grant execute on function public.admin_save_cycle_schedules(uuid,jsonb,boolean) to authenticated;

-- Student reads only own chosen exam/cycle, no guessed day or cross-student lookup.
create function public.student_get_exam_schedule(p_exam_id uuid)
returns jsonb language plpgsql security definer stable set search_path='' as $$
declare pref public.student_exam_preferences%rowtype; c public.exam_cycles%rowtype; s public.exam_cycle_schedules%rowtype; st uuid; n bigint; v_key text;
begin
 if auth.uid() is null then raise exception 'Sign in required' using errcode='42501';end if;
 select * into pref from public.student_exam_preferences where student_id=auth.uid() and exam_id=p_exam_id;
 if not found or not exists(select 1 from public.exams where id=p_exam_id and is_active and engine_ready) then return null;end if;
 select * into c from public.exam_cycles where exam_id=p_exam_id and lower(trim(name))=lower(trim(pref.target_exam_cycle));
 if not found then return jsonb_build_object('status','awaited');end if;
 if c.lifecycle in ('completed','archived') then return jsonb_build_object('status','completed','cycle',c.name);end if;
 if c.scheduling_method='common' then v_key:='common';
 elsif c.scheduling_method='subject' then v_key:='subject:'||pref.selected_subject_id;
 else
  -- Only resolve a stage if unambiguous; multi-stage active-stage context comes later.
  select count(*),(array_agg(id))[1] into n,st from public.exam_stages where exam_id=p_exam_id;
  if n=1 then
   if c.scheduling_method='stage' then v_key:='stage:'||st;
   else v_key:='stage_subject:'||st||':'||pref.selected_subject_id;end if;
  end if;
 end if;
 select * into s from public.exam_cycle_schedules where cycle_id=c.id and scope_key=v_key;
 return jsonb_build_object('cycle',c.name,'status',coalesce(s.status,'awaited'),'start_date',s.start_date,'end_date',s.end_date,'expected_month',c.expected_month,'official_url',coalesce(s.official_url,c.official_url));
end;$$;
revoke all on function public.student_get_exam_schedule(uuid) from public,anon,authenticated;
grant execute on function public.student_get_exam_schedule(uuid) to authenticated;
-- Retain legacy records for rollback/reference; stop legacy browser mutations.
revoke insert,update,delete on public.subject_exam_schedules,public.exam_schedule_settings from public,anon,authenticated;
