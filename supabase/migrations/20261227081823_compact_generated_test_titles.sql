-- Short, consistent generated test titles. Only title expressions change.
begin;
do $migration$
declare
 f record;
 original text;
 patched text;
begin
 for f in
  select p.oid,p.proname from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname='public' and p.proname in (
   'student_start_practice_test','student_start_quick_practice',
   'student_start_analytics_focused_practice','student_start_smart_quiz','student_reattempt_test'
  )
 loop
  original:=pg_get_functiondef(f.oid);
  patched:=original;
  case f.proname
   when 'student_start_practice_test' then
    patched:=replace(patched,$old$'Personalised Practice · '||to_char(now(),'YYYY-MM-DD HH24:MI')$old$,$new$'Smart Practice'$new$);
   when 'student_start_quick_practice' then
    patched:=replace(replace(patched,$old$'Quick Practice · 10 Questions'$old$,$new$'Quick Drill'$new$),$old$'Quick Practice · 20 Questions'$old$,$new$'Quick Drill'$new$);
   when 'student_start_analytics_focused_practice' then
    patched:=replace(patched,$old$'Unit Focus Practice'$old$,$new$'Unit Drill'$new$);
   when 'student_start_smart_quiz' then
    patched:=replace(patched,$old$'Smart Quiz · '||to_char(now(),'YYYY-MM-DD HH24:MI')$old$,$new$'Target Drill'$new$);
   when 'student_reattempt_test' then
    patched:=replace(patched,$old$'Reattempt · ' || v_source.title$old$,$new$v_source.title$new$);
  end case;
  if patched=original then
   raise exception 'Expected title expression not found in %',f.oid::regprocedure;
  end if;
  execute patched;
 end loop;
end;
$migration$;

-- Normalize only recognized automatically generated legacy titles.
-- Student attempts, responses, scores, source links and custom titles are unchanged.
with legacy as (
 select id,case
  when title ~ '^(Reattempt · )*Personalised Practice( · [0-9]{4}-[0-9]{2}-[0-9]{2} [0-9]{2}:[0-9]{2})?$' then 'Smart Practice'
  when title ~ '^(Reattempt · )*Quick Practice · (10|20) Questions$' then 'Quick Drill'
  when title ~ '^(Reattempt · )*Unit Focus Practice$' then 'Unit Drill'
  when title ~ '^(Reattempt · )*Smart Quiz( · [0-9]{4}-[0-9]{2}-[0-9]{2} [0-9]{2}:[0-9]{2})?$' then 'Target Drill'
 end as new_title
 from public.tests
 where mode='practice' and creation_type='generated'
)
update public.tests t set title=l.new_title
from legacy l where t.id=l.id and l.new_title is not null and t.title is distinct from l.new_title;
-- Existing generated reattempts with a recorded source use that source's title.
update public.tests t set title=s.title
from public.tests s
where t.source_reattempt_test_id=s.id and t.mode='practice' and t.creation_type='generated'
 and t.title like 'Reattempt · %' and s.title not like 'Reattempt · %';
notify pgrst,'reload schema';
commit;