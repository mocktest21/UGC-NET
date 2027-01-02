-- Keep original content and answer key for every attempt, including active attempts.
-- Do not expose answer snapshots to API roles.
lock table public.student_responses in share row exclusive mode;
create table private.attempt_question_snapshots(
 attempt_id uuid not null,
 test_question_id uuid not null,
 question_version_id uuid not null references public.question_versions(id) on delete restrict,
 answer_key jsonb not null,
 evaluation_rules jsonb,
 primary key(attempt_id,test_question_id),
 foreign key(attempt_id,test_question_id) references public.student_responses(attempt_id,test_question_id) on delete cascade
);
create index attempt_question_snapshots_version_idx on private.attempt_question_snapshots(question_version_id);
alter table private.attempt_question_snapshots enable row level security;
revoke all on private.attempt_question_snapshots from public,anon,authenticated;
insert into private.attempt_question_snapshots(attempt_id,test_question_id,question_version_id,answer_key,evaluation_rules)
select sr.attempt_id,sr.test_question_id,tq.question_version_id,ak.answer_key,ak.evaluation_rules
from public.student_responses sr join public.test_questions tq on tq.id=sr.test_question_id
join public.test_question_answer_keys ak on ak.test_question_id=tq.id;
do $check$ begin
 if (select count(*) from private.attempt_question_snapshots)<>(select count(*) from public.student_responses) then raise exception 'Incomplete historical question snapshots';end if;
end $check$;
-- New practice attempts may use the latest approved version, including completed-live replays.
-- Never replace a test-specific evaluation override, nor change an active live cohort's version.
create function private.capture_attempt_question_snapshot() returns trigger language plpgsql security definer set search_path='' as $fn$
declare rec record; latest record;
begin
 select tq.question_id,tq.question_version_id,ak.answer_key,ak.evaluation_rules,t.mode,tq.test_id into rec
 from public.test_questions tq join public.test_question_answer_keys ak on ak.test_question_id=tq.id
 join public.test_attempts a on a.id=new.attempt_id and a.test_id=tq.test_id join public.tests t on t.id=tq.test_id where tq.id=new.test_question_id;
 if not found then raise exception 'Attempt question snapshot unavailable';end if;
 if rec.mode='practice' and not private.assessment_question_reserved(rec.question_id) then
  select k.current_version_id,vk.answer_key,vk.evaluation_rules into latest
  from public.questions q join public.question_answer_keys k on k.question_id=q.id
  join public.question_versions v on v.id=k.current_version_id and v.question_id=q.id
  join public.question_version_answer_keys vk on vk.question_version_id=v.id
  join public.question_version_answer_keys oldkey on oldkey.question_version_id=rec.question_version_id
  where q.id=rec.question_id and q.status='approved'
    and rec.answer_key is not distinct from oldkey.answer_key
    and coalesce(rec.evaluation_rules,'{}'::jsonb) is not distinct from coalesce(oldkey.evaluation_rules,'{}'::jsonb);
  if found then rec.question_version_id:=latest.current_version_id;rec.answer_key:=latest.answer_key;rec.evaluation_rules:=latest.evaluation_rules;end if;
 end if;
 insert into private.attempt_question_snapshots(attempt_id,test_question_id,question_version_id,answer_key,evaluation_rules)
 values(new.attempt_id,new.test_question_id,rec.question_version_id,rec.answer_key,rec.evaluation_rules);
 return new;
end $fn$;
revoke all on function private.capture_attempt_question_snapshot() from public,anon,authenticated;
create trigger capture_attempt_question_snapshot after insert on public.student_responses for each row execute function private.capture_attempt_question_snapshot();
-- Update linked reusable tests only when an admin approves a version. Existing attempts have pinned snapshots.
-- Live windows that have begun and explicit test-level overrides are deliberately preserved.
create function private.sync_approved_question_version() returns trigger language plpgsql security definer set search_path='' as $fn$
declare fresh record; target record; changed integer:=0; n integer; skipped integer:=0;
begin
 if new.status<>'approved' or old.status='approved' then return new;end if;
 select k.current_version_id,vk.answer_key,vk.evaluation_rules into fresh from public.question_answer_keys k
 join public.question_versions v on v.id=k.current_version_id and v.question_id=new.id join public.question_version_answer_keys vk on vk.question_version_id=v.id where k.question_id=new.id;
 if not found then raise exception 'Approved version has no answer snapshot';end if;
 for target in select t.id,t.mode,t.status,t.starts_at from public.tests t
 where t.status in ('draft','published') and exists(select 1 from public.test_questions tq where tq.test_id=t.id and tq.question_id=new.id and tq.question_version_id<>fresh.current_version_id)
 order by t.id for update of t loop
  if target.mode='live' and (target.status='published' and (target.starts_at is null or target.starts_at<=clock_timestamp()) or exists(select 1 from public.test_attempts a where a.test_id=target.id)) then skipped:=skipped+1;continue;end if;
  -- Skip the whole repeated-question set if any position has an explicit local evaluation override.
  if exists(select 1 from public.test_questions tq left join public.test_question_answer_keys ak on ak.test_question_id=tq.id
    left join public.question_version_answer_keys vk on vk.question_version_id=tq.question_version_id
    where tq.test_id=target.id and tq.question_id=new.id and (ak.test_question_id is null or vk.question_version_id is null or ak.answer_key is distinct from vk.answer_key or coalesce(ak.evaluation_rules,'{}'::jsonb) is distinct from coalesce(vk.evaluation_rules,'{}'::jsonb))) then skipped:=skipped+1;continue;end if;
  update public.test_question_answer_keys ak set answer_key=fresh.answer_key,evaluation_rules=fresh.evaluation_rules from public.test_questions tq
  where ak.test_question_id=tq.id and tq.test_id=target.id and tq.question_id=new.id and tq.question_version_id<>fresh.current_version_id;
  update public.test_questions set question_version_id=fresh.current_version_id where test_id=target.id and question_id=new.id and question_version_id<>fresh.current_version_id;
  get diagnostics n=row_count;changed:=changed+n;
 end loop;
 insert into public.admin_audit_logs(admin_id,action,entity_type,entity_id,details) values(auth.uid(),'approved_question_synchronized','question',new.id,jsonb_build_object('version_id',fresh.current_version_id,'updated_test_positions',changed,'preserved_test_sets',skipped));
 return new;
end $fn$;
revoke all on function private.sync_approved_question_version() from public,anon,authenticated;
create trigger sync_approved_question_version after update of status on public.questions for each row when (new.status='approved' and old.status is distinct from new.status) execute function private.sync_approved_question_version();
-- Corrections are supplemental to historical answers/results, never a silent regrade.
create function private.student_visible_question_correction(p_attempt uuid,p_tq uuid) returns jsonb language sql stable set search_path='' as $fn$
select jsonb_build_object('version_id',v.id,'version_number',v.version_number,'previous_version_number',oldv.version_number,
 'prompt',v.prompt,'stimulus',v.stimulus,'options',v.options,'explanation',v.explanation,'answer_key',vk.answer_key,'question_type',v.question_type,'approved_at',q.updated_at)
from private.attempt_question_snapshots snap join public.test_attempts a on a.id=snap.attempt_id
join public.test_questions tq on tq.id=snap.test_question_id and tq.test_id=a.test_id
join public.questions q on q.id=tq.question_id join public.question_answer_keys k on k.question_id=q.id
join public.question_versions oldv on oldv.id=snap.question_version_id and oldv.question_id=q.id
join public.question_versions v on v.id=k.current_version_id and v.question_id=q.id
join public.question_version_answer_keys vk on vk.question_version_id=v.id
where snap.attempt_id=p_attempt and snap.test_question_id=p_tq and a.student_id=auth.uid()
and q.status='approved' and v.version_number>oldv.version_number and public.student_result_released(a.id,true)
and public.student_context_allowed(q.exam_id,q.paper_id,q.subject_id) and not private.assessment_question_reserved(q.id)
$fn$;
revoke all on function private.student_visible_question_correction(uuid,uuid) from public,anon,authenticated;
do $patch$
declare ddl text:=pg_get_functiondef('public.student_get_attempt_questions(uuid)'::regprocedure);old_part text;new_part text;
begin
old_part:=$old$from public.test_questions tq join public.question_versions qv on qv.id=tq.question_version_id
  join public.questions q on q.id=tq.question_id
  join public.student_responses sr on sr.test_question_id=tq.id and sr.attempt_id=v_attempt.id$old$;new_part:=$new$from public.test_questions tq
  join public.questions q on q.id=tq.question_id
  join public.student_responses sr on sr.test_question_id=tq.id and sr.attempt_id=v_attempt.id
  join private.attempt_question_snapshots snap on snap.attempt_id=sr.attempt_id and snap.test_question_id=tq.id
  join public.question_versions qv on qv.id=snap.question_version_id$new$;
if (length(ddl)-length(replace(ddl,old_part,'')))/length(old_part)<>1 then raise exception 'Unexpected source in public.student_get_attempt_questions(uuid): %',left(old_part,100);end if;
ddl:=replace(ddl,old_part,new_part);
execute ddl;
end $patch$;
do $patch$
declare ddl text:=pg_get_functiondef('public.student_save_practice_response(uuid,uuid,jsonb,boolean)'::regprocedure);old_part text;new_part text;
begin
old_part:=$old$from public.test_questions tq join public.question_versions vv on vv.id=tq.question_version_id where tq.id=p_test_question_id and tq.test_id=a.test_id$old$;new_part:=$new$from public.test_questions tq join private.attempt_question_snapshots snap on snap.test_question_id=tq.id and snap.attempt_id=a.id join public.question_versions vv on vv.id=snap.question_version_id where tq.id=p_test_question_id and tq.test_id=a.test_id$new$;
if (length(ddl)-length(replace(ddl,old_part,'')))/length(old_part)<>1 then raise exception 'Unexpected source in public.student_save_practice_response(uuid,uuid,jsonb,boolean): %',left(old_part,100);end if;
ddl:=replace(ddl,old_part,new_part);
execute ddl;
end $patch$;
do $patch$
declare ddl text:=pg_get_functiondef('public.student_get_attempt_result(uuid)'::regprocedure);old_part text;new_part text;
begin
old_part:=$old$join public.question_versions qv on qv.id = tq.question_version_id
  join public.test_question_answer_keys ak on ak.test_question_id = tq.id$old$;new_part:=$new$join private.attempt_question_snapshots ak on ak.test_question_id=tq.id and ak.attempt_id=sr.attempt_id
  join public.question_versions qv on qv.id=ak.question_version_id$new$;
if (length(ddl)-length(replace(ddl,old_part,'')))/length(old_part)<>1 then raise exception 'Unexpected source in public.student_get_attempt_result(uuid): %',left(old_part,100);end if;
ddl:=replace(ddl,old_part,new_part);
old_part:=$old$'evaluation_status',case when v_solutions and private.is_bonus_question(ak.evaluation_rules) then 'dropped_award_all' else null end$old$;new_part:=$new$'evaluation_status',case when v_solutions and private.is_bonus_question(ak.evaluation_rules) then 'dropped_award_all' else null end,
    'corrected_question',case when v_solutions then private.student_visible_question_correction(sr.attempt_id,tq.id) else null end$new$;
if (length(ddl)-length(replace(ddl,old_part,'')))/length(old_part)<>1 then raise exception 'Unexpected source in public.student_get_attempt_result(uuid): %',left(old_part,100);end if;
ddl:=replace(ddl,old_part,new_part);
execute ddl;
end $patch$;
do $patch$
declare ddl text:=pg_get_functiondef('public.student_report_question(uuid,uuid,text,text)'::regprocedure);old_part text;new_part text;
begin
old_part:=$old$select tq.question_id,tq.question_version_id into qid,vid$old$;new_part:=$new$select tq.question_id,snap.question_version_id into qid,vid$new$;
if (length(ddl)-length(replace(ddl,old_part,'')))/length(old_part)<>1 then raise exception 'Unexpected source in public.student_report_question(uuid,uuid,text,text): %',left(old_part,100);end if;
ddl:=replace(ddl,old_part,new_part);
old_part:=$old$join public.student_responses sr on sr.attempt_id=a.id and sr.test_question_id=tq.id
 where a.id=p_attempt_id$old$;new_part:=$new$join public.student_responses sr on sr.attempt_id=a.id and sr.test_question_id=tq.id
 join private.attempt_question_snapshots snap on snap.attempt_id=a.id and snap.test_question_id=tq.id
 where a.id=p_attempt_id$new$;
if (length(ddl)-length(replace(ddl,old_part,'')))/length(old_part)<>1 then raise exception 'Unexpected source in public.student_report_question(uuid,uuid,text,text): %',left(old_part,100);end if;
ddl:=replace(ddl,old_part,new_part);
execute ddl;
end $patch$;
do $patch$
declare ddl text:=pg_get_functiondef('public.student_get_personal_notebook()'::regprocedure);old_part text;new_part text;
begin
old_part:=$old$select tq.question_id,tq.question_version_id,tq.id tqid$old$;new_part:=$new$select tq.question_id,ak.question_version_id,tq.id tqid$new$;
if (length(ddl)-length(replace(ddl,old_part,'')))/length(old_part)<>1 then raise exception 'Unexpected source in public.student_get_personal_notebook(): %',left(old_part,100);end if;
ddl:=replace(ddl,old_part,new_part);
old_part:=$old$join public.test_question_answer_keys ak on ak.test_question_id=tq.id join public.questions$old$;new_part:=$new$join private.attempt_question_snapshots ak on ak.test_question_id=tq.id and ak.attempt_id=sr.attempt_id join public.questions$new$;
if (length(ddl)-length(replace(ddl,old_part,'')))/length(old_part)<>1 then raise exception 'Unexpected source in public.student_get_personal_notebook(): %',left(old_part,100);end if;
ddl:=replace(ddl,old_part,new_part);
old_part:=$old$join public.test_question_answer_keys ak on ak.test_question_id=l.tqid$old$;new_part:=$new$join private.attempt_question_snapshots ak on ak.test_question_id=l.tqid and ak.attempt_id=l.attempt_id$new$;
if (length(ddl)-length(replace(ddl,old_part,'')))/length(old_part)<>1 then raise exception 'Unexpected source in public.student_get_personal_notebook(): %',left(old_part,100);end if;
ddl:=replace(ddl,old_part,new_part);
old_part:=$old$left join public.test_question_answer_keys ak on ak.test_question_id=e.tqid$old$;new_part:=$new$join private.attempt_question_snapshots ak on ak.test_question_id=e.tqid and ak.attempt_id=e.attempt_id$new$;
if (length(ddl)-length(replace(ddl,old_part,'')))/length(old_part)<>1 then raise exception 'Unexpected source in public.student_get_personal_notebook(): %',left(old_part,100);end if;
ddl:=replace(ddl,old_part,new_part);
old_part:=$old$'wrongCount',h.incorrect_count) item$old$;new_part:=$new$'wrongCount',h.incorrect_count,'corrected_question',private.student_visible_question_correction(l.attempt_id,l.tqid)) item$new$;
if (length(ddl)-length(replace(ddl,old_part,'')))/length(old_part)<>1 then raise exception 'Unexpected source in public.student_get_personal_notebook(): %',left(old_part,100);end if;
ddl:=replace(ddl,old_part,new_part);
old_part:=$old$'correctAnswer',case when e.solutions and not private.is_bonus_question(ak.evaluation_rules) then ak.answer_key else null end,$old$;new_part:=$new$'correctAnswer',case when e.solutions and not private.is_bonus_question(ak.evaluation_rules) then ak.answer_key else null end,'corrected_question',case when e.solutions then private.student_visible_question_correction(e.attempt_id,e.tqid) else null end,$new$;
if (length(ddl)-length(replace(ddl,old_part,'')))/length(old_part)<>1 then raise exception 'Unexpected source in public.student_get_personal_notebook(): %',left(old_part,100);end if;
ddl:=replace(ddl,old_part,new_part);
execute ddl;
end $patch$;
do $patch$
declare ddl text:=pg_get_functiondef('public.can_read_question_image_snapshot(text)'::regprocedure);old_part text;new_part text;
begin
old_part:=$old$join public.test_questions tq on tq.test_id=t.id join public.question_versions v on v.id=tq.question_version_id$old$;new_part:=$new$join public.test_questions tq on tq.test_id=t.id join private.attempt_question_snapshots snap on snap.attempt_id=a.id and snap.test_question_id=tq.id join public.question_versions v on v.id=snap.question_version_id$new$;
if (length(ddl)-length(replace(ddl,old_part,'')))/length(old_part)<>1 then raise exception 'Unexpected source in public.can_read_question_image_snapshot(text): %',left(old_part,100);end if;
ddl:=replace(ddl,old_part,new_part);
old_part:=$old$or (v.explanation @> ref and public.student_result_released(a.id,true))
 ));$old$;new_part:=$new$or (v.explanation @> ref and public.student_result_released(a.id,true))
 )) or exists(select 1 from public.test_attempts a join private.attempt_question_snapshots snap on snap.attempt_id=a.id join public.test_questions tq on tq.id=snap.test_question_id and tq.test_id=a.test_id join public.questions q on q.id=tq.question_id join public.question_answer_keys k on k.question_id=q.id join public.question_versions v on v.id=k.current_version_id and v.question_id=q.id
 where a.student_id=actor and q.status='approved' and v.id<>snap.question_version_id and public.student_result_released(a.id,true) and public.student_context_allowed(q.exam_id,q.paper_id,q.subject_id) and not private.assessment_question_reserved(q.id)
 and (v.prompt @> ref or v.stimulus @> ref or v.options @> jsonb_build_array(ref) or v.explanation @> ref));$new$;
if (length(ddl)-length(replace(ddl,old_part,'')))/length(old_part)<>1 then raise exception 'Unexpected source in public.can_read_question_image_snapshot(text): %',left(old_part,100);end if;
ddl:=replace(ddl,old_part,new_part);
execute ddl;
end $patch$;
do $patch$
declare ddl text:=pg_get_functiondef('public.student_submit_practice_test(uuid)'::regprocedure);old_part text;new_part text;
begin
old_part:=$old$join public.test_question_answer_keys ak on ak.test_question_id=tq.id$old$;new_part:=$new$join private.attempt_question_snapshots ak on ak.test_question_id=tq.id and ak.attempt_id=p_attempt_id$new$;
if (length(ddl)-length(replace(ddl,old_part,'')))/length(old_part)<>2 then raise exception 'Unexpected source in public.student_submit_practice_test(uuid): %',left(old_part,100);end if;
ddl:=replace(ddl,old_part,new_part);
execute ddl;
end $patch$;
do $patch$
declare ddl text:=pg_get_functiondef('public.finalize_one_expired_live_attempt(uuid)'::regprocedure);old_part text;new_part text;
begin
old_part:=$old$join public.test_question_answer_keys ak on ak.test_question_id=tq.id$old$;new_part:=$new$join private.attempt_question_snapshots ak on ak.test_question_id=tq.id and ak.attempt_id=p_attempt_id$new$;
if (length(ddl)-length(replace(ddl,old_part,'')))/length(old_part)<>2 then raise exception 'Unexpected source in public.finalize_one_expired_live_attempt(uuid): %',left(old_part,100);end if;
ddl:=replace(ddl,old_part,new_part);
execute ddl;
end $patch$;
do $patch$
declare ddl text:=pg_get_functiondef('private.finalize_expired_attempts()'::regprocedure);old_part text;new_part text;
begin
old_part:=$old$join public.test_question_answer_keys ak on ak.test_question_id=tq.id$old$;new_part:=$new$join private.attempt_question_snapshots ak on ak.test_question_id=tq.id and ak.attempt_id=v_id$new$;
if (length(ddl)-length(replace(ddl,old_part,'')))/length(old_part)<>2 then raise exception 'Unexpected source in private.finalize_expired_attempts(): %',left(old_part,100);end if;
ddl:=replace(ddl,old_part,new_part);
execute ddl;
end $patch$;
-- Both extra storage-path guards defer to the stricter snapshot/solution-release guard.
create or replace function public.can_read_studio_question_image(p_path text) returns boolean language sql stable security definer set search_path='' as $fn$
select public.is_mockmaster_admin() or (p_path ~ '^studio/[0-9a-f-]{36}/[0-9a-f-]{36}\.(png|jpg|webp)$' and public.can_read_question_image_snapshot(p_path))
$fn$;
create or replace function public.can_read_unified_question_image(p_path text) returns boolean language sql stable security definer set search_path='' as $fn$
select public.is_mockmaster_admin() or (p_path ~ '^unified/[0-9a-f-]{36}/[0-9a-f-]{36}[.](png|jpg|webp)$' and public.can_read_question_image_snapshot(p_path))
$fn$;
