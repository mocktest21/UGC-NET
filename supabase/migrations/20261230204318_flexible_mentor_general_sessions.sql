-- A general session is an internal bookable duration/price, not a mandatory discussion category.
alter table mentorship_private.services add column if not exists is_general boolean not null default false;
create unique index if not exists mentor_one_general_session on mentorship_private.services(mentor_id) where is_general;
create or replace function public.admin_mentor_general_save(p_mentor_id uuid,p_duration_minutes integer,p_price_paise integer,p_publish boolean default false)
returns uuid language plpgsql security definer set search_path='' as $$
declare sid uuid;
begin
 perform question_report_private.require_admin();
 if p_mentor_id is null or p_duration_minutes is null or p_duration_minutes not between 10 and 180 or p_price_paise is null or p_price_paise not between 0 and 10000000 then raise exception 'Enter a valid session duration and fee' using errcode='22023';end if;
 perform pg_advisory_xact_lock(hashtextextended('mentor:'||p_mentor_id::text,0));
 if not exists(select 1 from mentorship_private.mentors where id=p_mentor_id) then raise exception 'Save the mentor profile first' using errcode='P0002';end if;
 insert into mentorship_private.services(mentor_id,title,description,duration_minutes,price_paise,active,is_general)
 values(p_mentor_id,'General 1-to-1 session','Discuss any topic you would like with your mentor.',p_duration_minutes,p_price_paise,true,true)
 on conflict (mentor_id) where is_general do update set duration_minutes=excluded.duration_minutes,price_paise=excluded.price_paise,active=true,updated_at=now() returning id into sid;
 insert into public.admin_audit_logs(admin_id,action,entity_type,entity_id,details) values(auth.uid(),'mentor_general_session_saved','mentor_service',sid,jsonb_build_object('mentor_id',p_mentor_id,'duration_minutes',p_duration_minutes,'price_paise',p_price_paise));
 if p_publish then
 if not public.admin_mentor_state(p_mentor_id,'published') then raise exception 'Publish not confirmed';end if;
 end if;
 return sid;
end $$;
revoke all on function public.admin_mentor_general_save(uuid,integer,integer,boolean) from public,anon,authenticated;
grant execute on function public.admin_mentor_general_save(uuid,integer,integer,boolean) to authenticated;
CREATE OR REPLACE FUNCTION public.student_mentor_catalog(p_search text DEFAULT NULL::text, p_subject_id uuid DEFAULT NULL::uuid, p_page integer DEFAULT 1)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
 perform question_report_private.require_student();
 return coalesce((select jsonb_agg(to_jsonb(x)) from (
 select m.id,m.name,m.headline,m.bio,m.qualifications,m.expertise,m.languages,m.education,m.experience_years,m.photo_path,m.verified,
 coalesce((select jsonb_agg(s.name order by s.name) from mentorship_private.mentor_subjects ms join public.subjects s on s.id=ms.subject_id where ms.mentor_id=m.id),'[]') subjects,
 (select round(avg(r.rating),1) from mentorship_private.reviews r join mentorship_private.bookings b on b.id=r.booking_id where b.mentor_id=m.id and r.state='published') rating,
 (select count(*) from mentorship_private.reviews r join mentorship_private.bookings b on b.id=r.booking_id where b.mentor_id=m.id and r.state='published') review_count,
 (select count(*) from mentorship_private.bookings b where b.mentor_id=m.id and b.status='completed') completed_sessions,
 coalesce((select jsonb_agg(jsonb_build_object('id',s.id,'title',s.title,'description',s.description,'durationMinutes',s.duration_minutes,'pricePaise',s.price_paise,'booking_enabled',s.price_paise=0,'is_general',s.is_general) order by s.is_general desc,s.title) from mentorship_private.services s where s.mentor_id=m.id and s.active),'[]') sessions
 from mentorship_private.mentors m where m.state='published' and (p_search is null or m.name ilike '%'||left(p_search,100)||'%' or m.headline ilike '%'||left(p_search,100)||'%') and (p_subject_id is null or exists(select 1 from mentorship_private.mentor_subjects ms where ms.mentor_id=m.id and ms.subject_id=p_subject_id)) order by m.name,m.id limit 50 offset (least(greatest(coalesce(p_page,1),1),1000000)::bigint-1)*50
 ) x),'[]');
end $function$;
;
