-- Remove the temporary General Paper unit only if it is still empty.
delete from public.units u using public.subjects s,public.papers p
where u.subject_id=s.id and s.paper_id=p.id and p.code='PAPER_1' and s.name='General Paper'
and u.unit_number=11 and u.name='Misc'
and not exists(select 1 from public.questions q where q.unit_id=u.id)
and not exists(select 1 from public.topics t where t.unit_id=u.id);
