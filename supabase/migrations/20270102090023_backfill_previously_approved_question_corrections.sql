-- Backfill only safely synchronizable previously approved corrections.
-- Historical attempt snapshots already exist, and explicit test overrides are kept.
do $sync$
declare target record; latest record; n integer; changed integer:=0;
begin
 for target in select t.id,t.mode,t.status,t.starts_at from public.tests t
 where t.status in ('draft','published') and exists(select 1 from public.test_questions tq join public.questions q on q.id=tq.question_id join public.question_answer_keys k on k.question_id=q.id where tq.test_id=t.id and q.status='approved' and tq.question_version_id<>k.current_version_id)
 order by t.id for update of t loop
  if target.mode='live' and ((target.status='published' and (target.starts_at is null or target.starts_at<=clock_timestamp())) or exists(select 1 from public.test_attempts a where a.test_id=target.id)) then continue;end if;
  for latest in select distinct tq.question_id,k.current_version_id,vk.answer_key,vk.evaluation_rules
   from public.test_questions tq join public.questions q on q.id=tq.question_id
   join public.question_answer_keys k on k.question_id=q.id
   join public.question_versions v on v.id=k.current_version_id and v.question_id=q.id
   join public.question_version_answer_keys vk on vk.question_version_id=v.id
   where tq.test_id=target.id and q.status='approved' and tq.question_version_id<>k.current_version_id
   and not exists(select 1 from public.test_questions own left join public.test_question_answer_keys ak on ak.test_question_id=own.id left join public.question_version_answer_keys oldkey on oldkey.question_version_id=own.question_version_id where own.test_id=target.id and own.question_id=tq.question_id and (ak.test_question_id is null or oldkey.question_version_id is null or ak.answer_key is distinct from oldkey.answer_key or coalesce(ak.evaluation_rules,'{}'::jsonb) is distinct from coalesce(oldkey.evaluation_rules,'{}'::jsonb))) loop
   update public.test_question_answer_keys ak set answer_key=latest.answer_key,evaluation_rules=latest.evaluation_rules from public.test_questions tq where ak.test_question_id=tq.id and tq.test_id=target.id and tq.question_id=latest.question_id and tq.question_version_id<>latest.current_version_id;
   update public.test_questions set question_version_id=latest.current_version_id where test_id=target.id and question_id=latest.question_id and question_version_id<>latest.current_version_id;
   get diagnostics n=row_count;changed:=changed+n;
  end loop;
 end loop;
 raise notice 'Synchronized % previously approved test positions',changed;
end $sync$;
