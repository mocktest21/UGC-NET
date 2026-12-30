-- F8.1: one canonical primary exam, existing enrollments retained.
create schema if not exists student_workspace_private;
revoke all on schema student_workspace_private from public,anon,authenticated;
create table if not exists student_workspace_private.primary_exams(
 student_id uuid primary key references auth.users(id) on delete cascade,
 exam_id uuid not null,
 updated_at timestamptz not null default now(),
 foreign key(student_id,exam_id) references public.student_exam_preferences(student_id,exam_id) on delete cascade
);
alter table student_workspace_private.primary_exams enable row level security;
revoke all on student_workspace_private.primary_exams from public,anon,authenticated;
create or replace function public.student_exam_workspace()
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare s uuid:=question_report_private.require_student();primary_id uuid; rows jsonb;
begin
 select e.id into primary_id from public.student_exam_preferences x join public.exams e on e.id=x.exam_id left join student_workspace_private.primary_exams p on p.student_id=x.student_id and p.exam_id=x.exam_id where x.student_id=s and e.is_active and e.engine_ready order by (p.exam_id is not null) desc,x.created_at,e.display_order,e.id limit 1;
 select coalesce(jsonb_agg(to_jsonb(v) order by v.display_order,v.name),'[]') into rows from (
 select e.id,e.code,e.name,e.display_order,(x.student_id is not null) enrolled,x.selected_subject_id,x.category,x.qualification_goal,x.target_exam_cycle,x.is_pwd,
 coalesce((select jsonb_agg(jsonb_build_object('id',g.id,'name',g.name,'display_order',g.display_order) order by g.display_order,g.id) from public.exam_stages g where g.exam_id=e.id),'[]') stages,
 coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'name',p.name,'code',p.code,'stage_id',p.stage_id,'is_compulsory',p.is_compulsory,'subjects',coalesce((select jsonb_agg(jsonb_build_object('id',j.id,'name',j.name,'code',j.code) order by j.display_order,j.id) from public.subjects j where j.exam_id=e.id and j.paper_id=p.id and j.is_active),'[]')) order by p.display_order,p.id) from public.papers p where p.exam_id=e.id and p.is_active),'[]') papers
 from public.exams e left join public.student_exam_preferences x on x.exam_id=e.id and x.student_id=s where e.is_active and e.engine_ready
 ) v;
 return jsonb_build_object('primary_exam_id',primary_id,'exams',rows,'unavailable_enrollments',(select count(*) from public.student_exam_preferences x join public.exams e on e.id=x.exam_id where x.student_id=s and not(e.is_active and e.engine_ready)));
end $$;
revoke all on function public.student_exam_workspace() from public,anon,authenticated;
grant execute on function public.student_exam_workspace() to authenticated;
create or replace function public.student_save_exam_workspace(p_primary_exam_id uuid,p_enrollments jsonb,p_primary_preferences jsonb default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare s uuid:=question_report_private.require_student();item jsonb;e uuid;j uuid;existing_subject uuid;seen uuid[]:='{}';
begin
 if p_primary_exam_id is null or jsonb_typeof(p_enrollments) is distinct from 'array' or jsonb_array_length(p_enrollments) not between 1 and 30 then raise exception 'Choose an available primary exam' using errcode='22023';end if;
 if p_primary_preferences is not null and jsonb_typeof(p_primary_preferences) is distinct from 'object' then raise exception 'Invalid preferences' using errcode='22023';end if;
 perform pg_advisory_xact_lock(hashtextextended('student-exam-workspace:'||s::text,0));
 for item in select value from jsonb_array_elements(p_enrollments) loop
 if jsonb_typeof(item) is distinct from 'object' then raise exception 'Invalid exam selection' using errcode='22023';end if;
 e:=(item->>'exam_id')::uuid;j:=nullif(item->>'subject_id','')::uuid;
 if e is null or e=any(seen) or not exists(select 1 from public.exams where id=e and is_active and engine_ready) then raise exception 'Exam unavailable or duplicated' using errcode='22023';end if;
 seen:=array_append(seen,e);
 if j is not null and not exists(select 1 from public.subjects x join public.papers p on p.id=x.paper_id where x.id=j and x.exam_id=e and p.exam_id=e and x.is_active and p.is_active) then raise exception 'Subject does not belong to the selected exam' using errcode='22023';end if;
 -- An omitted subject preserves an existing preference. Never delete other enrollments.
 if not(item?'subject_id') then select x.selected_subject_id into j from public.student_exam_preferences x where x.student_id=s and x.exam_id=e;end if;
 if exists(select 1 from public.exams x where x.id=e and x.code='UGC_NET') and not exists(select 1 from public.subjects x join public.papers p on p.id=x.paper_id where x.id=j and x.exam_id=e and p.code='PAPER_2' and x.is_active and p.is_active) then raise exception 'Choose an active UGC NET Paper 2 subject' using errcode='22023';end if;
 insert into public.student_exam_preferences(student_id,exam_id,selected_subject_id) values(s,e,j) on conflict(student_id,exam_id) do update set selected_subject_id=excluded.selected_subject_id,updated_at=now() where public.student_exam_preferences.selected_subject_id is distinct from excluded.selected_subject_id;
 end loop;
 if not(p_primary_exam_id=any(seen)) then raise exception 'Primary exam must be selected' using errcode='22023';end if;
 if p_primary_preferences is not null then
 if length(coalesce(p_primary_preferences->>'category',''))>100 or length(coalesce(p_primary_preferences->>'qualification_goal',''))>150 or length(coalesce(p_primary_preferences->>'target_exam_cycle',''))>150 then raise exception 'Invalid preference length' using errcode='22023';end if;
 update public.student_exam_preferences set category=case when p_primary_preferences?'category' then nullif(p_primary_preferences->>'category','') else category end,qualification_goal=case when p_primary_preferences?'qualification_goal' then nullif(p_primary_preferences->>'qualification_goal','') else qualification_goal end,target_exam_cycle=case when p_primary_preferences?'target_exam_cycle' then nullif(p_primary_preferences->>'target_exam_cycle','') else target_exam_cycle end,is_pwd=case when p_primary_preferences?'is_pwd' then coalesce((p_primary_preferences->>'is_pwd')::boolean,false) else is_pwd end,updated_at=now() where student_id=s and exam_id=p_primary_exam_id;
 end if;
 insert into student_workspace_private.primary_exams(student_id,exam_id) values(s,p_primary_exam_id) on conflict(student_id) do update set exam_id=excluded.exam_id,updated_at=now();
 return public.student_exam_workspace();
end $$;
revoke all on function public.student_save_exam_workspace(uuid,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.student_save_exam_workspace(uuid,jsonb,jsonb) to authenticated;;
