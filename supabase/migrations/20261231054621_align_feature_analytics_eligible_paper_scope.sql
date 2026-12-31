create or replace function business_analytics_private.student_matches(student uuid,e uuid,p uuid,s uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select (e is null and p is null and s is null) or exists(
 select 1 from public.student_exam_preferences x where x.student_id=student and (e is null or x.exam_id=e)
 and ((p is null and s is null) or exists(
 select 1 from public.papers y left join public.paper_rules pr on pr.paper_id=y.id
 where y.exam_id=x.exam_id and (p is null or y.id=p) and coalesce(pr.subject_mode,'all')<>'multiple'
 and (s is null or exists(select 1 from public.subjects z where z.id=s and z.paper_id=y.id and z.exam_id=x.exam_id))
 and (not(coalesce(pr.subject_mode,'all')='one' or exists(select 1 from public.exam_full_length_patterns f where f.audience_paper_id=y.id))
 or exists(select 1 from public.subjects z where z.id=x.selected_subject_id and z.paper_id=y.id and (s is null or z.id=s)))
 )))
$$;;
