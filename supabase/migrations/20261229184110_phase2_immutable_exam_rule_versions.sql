
create table public.exam_rule_versions (
 id uuid primary key default gen_random_uuid(),stage_id uuid not null references public.exam_stages(id) on delete restrict,
 pattern_revision uuid not null,version_number integer not null check(version_number>0),pattern_snapshot jsonb not null,rule_config jsonb not null,
 created_by uuid references auth.users(id) on delete set null,created_at timestamptz not null default now(),unique(stage_id,version_number)
);
alter table public.exam_rule_versions enable row level security;
revoke all on public.exam_rule_versions from public,anon,authenticated;
grant select on public.exam_rule_versions to authenticated;
create policy "Exam rule versions admin read" on public.exam_rule_versions for select to authenticated using((select public.is_mockmaster_admin()));
create index exam_rule_versions_pattern_idx on public.exam_rule_versions(stage_id,pattern_revision,version_number desc);
alter table public.tests add column exam_rule_version_id uuid references public.exam_rule_versions(id) on delete restrict;
create function private.default_exam_rule_config() returns jsonb language sql immutable set search_path='' as $$
 select '{"timing_mode":"combined","windows":[],"languages":["en"],"allow_skip":true,"allow_answer_changes":true,"allow_early_submit":true,"qualification":[],"practice_defaults":{}}'::jsonb
$$;
revoke all on function private.default_exam_rule_config() from public,anon,authenticated;
create function private.capture_exam_pattern_revision() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_op='UPDATE' and new.revision=old.revision then
  if (to_jsonb(new)-'updated_at'-'updated_by') is distinct from (to_jsonb(old)-'updated_at'-'updated_by') then raise exception 'Pattern changes require a new revision';end if;
  return new;
 end if;
 perform pg_advisory_xact_lock(hashtextextended('exam-rule:'||new.stage_id::text,0));
 insert into public.exam_rule_versions(stage_id,pattern_revision,version_number,pattern_snapshot,rule_config,created_by)
 select new.stage_id,new.revision,coalesce(max(v.version_number),0)+1,to_jsonb(new)-'updated_by',private.default_exam_rule_config(),new.updated_by
 from public.exam_rule_versions v where v.stage_id=new.stage_id;
 return new;
end $$;
revoke all on function private.capture_exam_pattern_revision() from public,anon,authenticated;
create trigger capture_exam_pattern_revision after insert or update on public.exam_full_length_patterns for each row execute function private.capture_exam_pattern_revision();
insert into public.exam_rule_versions(stage_id,pattern_revision,version_number,pattern_snapshot,rule_config,created_by)
select stage_id,revision,1,to_jsonb(f)-'updated_by',private.default_exam_rule_config(),updated_by from public.exam_full_length_patterns f;

create function public.admin_save_exam_rule_version(p_stage_id uuid,p_expected_rule_id uuid,p_rules jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); fp public.exam_full_length_patterns%rowtype; prev public.exam_rule_versions%rowtype; saved public.exam_rule_versions%rowtype;
 mode text; w jsonb; c jsonb; d jsonb; k text; unit text; threshold numeric; total_seconds integer:=0; n integer:=0; label text; expected_labels text[]; actual_labels text[]:='{}'; seen text[]:='{}'; namekey text; section_max numeric; section_rule record; lang text; cfg jsonb; normalized_windows jsonb:='[]';
begin
 if actor is null or not public.is_mockmaster_admin() then raise exception 'Admin access required' using errcode='42501';end if;
 if jsonb_typeof(p_rules) is distinct from 'object' or pg_column_size(p_rules)>100000 then raise exception 'Invalid rule configuration';end if;
 if exists(select 1 from jsonb_object_keys(p_rules) x where x not in ('timing_mode','windows','languages','qualification','practice_defaults')) then raise exception 'Unsupported rule field; question caps and mandatory answers are not supported';end if;
 select * into fp from public.exam_full_length_patterns where stage_id=p_stage_id for share;
 if not found then raise exception 'Configure the full-length pattern first';end if;
 perform pg_advisory_xact_lock(hashtextextended('exam-rule:'||p_stage_id::text,0));
 select * into prev from public.exam_rule_versions where stage_id=p_stage_id order by version_number desc limit 1;
 if prev.id is distinct from p_expected_rule_id then raise exception 'Rule version changed. Reload before saving';end if;
 if prev.pattern_revision<>fp.revision then raise exception 'Pattern revision changed';end if;
 mode:=coalesce(p_rules->>'timing_mode','combined');
 if mode not in ('combined','per_paper','per_section') then raise exception 'Invalid timing mode';end if;
 if jsonb_typeof(coalesce(p_rules->'windows','[]'::jsonb))<>'array' or jsonb_typeof(coalesce(p_rules->'languages','["en"]'::jsonb))<>'array' or jsonb_typeof(coalesce(p_rules->'qualification','[]'::jsonb))<>'array' or jsonb_typeof(coalesce(p_rules->'practice_defaults','{}'::jsonb))<>'object' then raise exception 'Invalid rule fields';end if;
 if mode='combined' then
  if jsonb_array_length(coalesce(p_rules->'windows','[]'::jsonb))<>0 then raise exception 'Combined timer does not use separate windows';end if;
 else
  if mode='per_section' then select array_agg(x->>'label' order by ord) into expected_labels from jsonb_array_elements(fp.blocks) with ordinality as j(x,ord);
  else
   select array_agg(pid order by first_pos) into expected_labels from (select x->>'paper_id' pid,min(ord) first_pos from jsonb_array_elements(fp.blocks) with ordinality j(x,ord) group by x->>'paper_id') q;
   if exists(select 1 from (select x->>'paper_id' pid,min(ord) lo,max(ord) hi,count(*) ct from jsonb_array_elements(fp.blocks) with ordinality j(x,ord) group by x->>'paper_id') y where hi-lo+1<>ct) then raise exception 'Paper timer requires contiguous paper blocks';end if;
  end if;
  for w in select value from jsonb_array_elements(p_rules->'windows') loop
   n:=n+1;label:=w->>'key';
   if jsonb_typeof(w) is distinct from 'object' or label is distinct from expected_labels[n] or (w->>'seconds')::integer is null or (w->>'seconds')::integer not between 1 and 21600 then raise exception 'Windows must match ordered papers/sections with positive seconds';end if;
   normalized_windows:=normalized_windows||jsonb_build_array(jsonb_build_object('key',label,'seconds',(w->>'seconds')::integer,'offset_seconds',total_seconds));
   total_seconds:=total_seconds+(w->>'seconds')::integer;
  end loop;
  if n<>cardinality(expected_labels) or total_seconds<>fp.duration_minutes*60 then raise exception 'Separate timers must cover each paper/section exactly once and equal total duration';end if;
 end if;
 if jsonb_array_length(coalesce(p_rules->'languages','["en"]'::jsonb)) not between 1 and 20 then raise exception 'Select at least one language';end if;
 for lang in select jsonb_array_elements_text(coalesce(p_rules->'languages','["en"]'::jsonb)) loop
  if lang !~ '^[a-z]{2,3}(-[A-Za-z0-9]{2,8}){0,3}$' or lang=any(actual_labels) then raise exception 'Invalid or duplicate language code';end if; actual_labels:=array_append(actual_labels,lang);
 end loop;
 if jsonb_array_length(coalesce(p_rules->'qualification','[]'::jsonb))>200 then raise exception 'Too many qualification rules';end if;
 for c in select value from jsonb_array_elements(coalesce(p_rules->'qualification','[]'::jsonb)) loop
  if jsonb_typeof(c) is distinct from 'object' or coalesce(trim(c->>'goal'),'')='' or length(c->>'goal')>100 or coalesce(trim(c->>'category'),'')='' or length(c->>'category')>100 then raise exception 'Qualification requires goal and category';end if;
  namekey:=lower(trim(c->>'goal'))||':'||lower(trim(c->>'category'));if namekey=any(seen) then raise exception 'Duplicate qualification goal/category';end if;seen:=array_append(seen,namekey);
  unit:=c->>'unit';threshold:=(c->>'minimum')::numeric;
  if unit is null or unit not in ('marks','percentage') or threshold is null or threshold<0 or threshold>(case when unit='percentage' then 100 else fp.total_marks end) then raise exception 'Invalid overall qualifying threshold';end if;
  if jsonb_typeof(coalesce(c->'section_minimums','{}'::jsonb))<>'object' then raise exception 'Section minimums must be an object';end if;
  for section_rule in select * from jsonb_each_text(coalesce(c->'section_minimums','{}'::jsonb)) loop
   select (x->>'question_count')::integer*(x->>'marks')::numeric into section_max from jsonb_array_elements(fp.blocks)x where x->>'label'=section_rule.key;
   if not found or section_rule.value is null or section_rule.value::numeric<0 or section_rule.value::numeric>section_max then raise exception 'Invalid section qualifying marks';end if;
  end loop;
 end loop;
 for k,d in select * from jsonb_each(coalesce(p_rules->'practice_defaults','{}'::jsonb)) loop
  if k not in ('quick_practice','smart_quiz','custom_test','live_test','pyq','full_length') or jsonb_typeof(d)<>'object' then raise exception 'Invalid test mode defaults';end if;
  if exists(select 1 from jsonb_object_keys(d) x where x not in ('question_count','duration_minutes','marks','negative_marks','max_attempts','show_solutions')) then raise exception 'Unsupported default field';end if;
  if d ? 'question_count' and ((d->>'question_count')::integer is null or (d->>'question_count')::integer not between 1 and 300) then raise exception 'Invalid default question count';end if;
  if d ? 'duration_minutes' and ((d->>'duration_minutes')::integer is null or (d->>'duration_minutes')::integer not between 1 and 360) then raise exception 'Invalid default duration';end if;
  if d ? 'marks' and ((d->>'marks')::numeric is null or (d->>'marks')::numeric not between 0.01 and 100) then raise exception 'Invalid default marking';end if;
  if d ? 'negative_marks' and ((d->>'negative_marks')::numeric is null or (d->>'negative_marks')::numeric<0 or (d->>'negative_marks')::numeric>coalesce((d->>'marks')::numeric,100)) then raise exception 'Invalid default negative marking';end if;
  if d ? 'max_attempts' and d->>'max_attempts' is not null and (d->>'max_attempts')::integer not between 1 and 100 then raise exception 'Invalid test reattempt limit';end if;
  if d ? 'show_solutions' and jsonb_typeof(d->'show_solutions')<>'boolean' then raise exception 'Invalid solution visibility';end if;
 end loop;
 cfg:=private.default_exam_rule_config()||jsonb_build_object('timing_mode',mode,'windows',normalized_windows,'languages',coalesce(p_rules->'languages','["en"]'::jsonb),'qualification',coalesce(p_rules->'qualification','[]'::jsonb),'practice_defaults',coalesce(p_rules->'practice_defaults','{}'::jsonb));
 insert into public.exam_rule_versions(stage_id,pattern_revision,version_number,pattern_snapshot,rule_config,created_by)
 values(p_stage_id,fp.revision,prev.version_number+1,to_jsonb(fp)-'updated_by',cfg,actor) returning * into saved;
 insert into public.admin_audit_logs(admin_id,action,entity_type,entity_id,details) values(actor,'exam_rule_version_created','exam_stage',p_stage_id,jsonb_build_object('rule_id',saved.id,'version',saved.version_number));
 return to_jsonb(saved)-'created_by';
end $$;
revoke all on function public.admin_save_exam_rule_version(uuid,uuid,jsonb) from public,anon;
grant execute on function public.admin_save_exam_rule_version(uuid,uuid,jsonb) to authenticated;
create function public.admin_attach_exam_rule_version(p_test_id uuid,p_rule_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare t public.tests%rowtype; r public.exam_rule_versions%rowtype; actor uuid:=auth.uid();
begin
 if actor is null or not public.is_mockmaster_admin() then raise exception 'Admin access required' using errcode='42501';end if;
 select * into t from public.tests where id=p_test_id for update;
 if not found or t.status<>'draft' or t.test_category<>'full_length' or t.full_length_pattern is null then raise exception 'Only a new universal full-length draft may attach a rule version';end if;
 if exists(select 1 from public.test_attempts where test_id=t.id) then raise exception 'Attempt history prevents rule changes';end if;
 select * into r from public.exam_rule_versions where id=p_rule_id;
 if not found or r.stage_id::text is distinct from t.full_length_pattern->>'stage_id' or r.pattern_revision::text is distinct from t.full_length_pattern->>'revision' then raise exception 'Rule version does not match draft pattern revision';end if;
 if not public.full_length_snapshot_ready(t.id) then raise exception 'Draft does not match pattern snapshot';end if;
 update public.tests set exam_rule_version_id=r.id where id=t.id;
 insert into public.admin_audit_logs(admin_id,action,entity_type,entity_id,details) values(actor,'exam_rule_version_attached','test',t.id,jsonb_build_object('rule_id',r.id,'version',r.version_number));
 return jsonb_build_object('test_id',t.id,'rule_id',r.id,'timing_mode',r.rule_config->>'timing_mode');
end $$;
revoke all on function public.admin_attach_exam_rule_version(uuid,uuid) from public,anon;
grant execute on function public.admin_attach_exam_rule_version(uuid,uuid) to authenticated;
create function private.protect_published_exam_rule()
returns trigger language plpgsql set search_path='' as $$
begin
 if old.status<>'draft' and new.exam_rule_version_id is distinct from old.exam_rule_version_id then raise exception 'Rules must be attached before publication';end if;
 if new.exam_rule_version_id is not null and new.full_length_pattern is distinct from old.full_length_pattern and old.status<>'draft' then raise exception 'Published pattern snapshot cannot be changed';end if;
 return new;
end $$;
revoke all on function private.protect_published_exam_rule() from public,anon,authenticated;
create trigger protect_published_exam_rule before update on public.tests for each row execute function private.protect_published_exam_rule();
