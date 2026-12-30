create schema mentorship_private;
revoke all on schema mentorship_private from public,anon,authenticated;
create table mentorship_private.mentors(
 id uuid primary key default gen_random_uuid(),
 account_id uuid unique references auth.users(id) on delete set null,
 name text not null check(length(btrim(name)) between 1 and 150),
 headline text check(length(headline)<=200),
 bio text check(length(bio)<=4000),
 qualifications text[] not null default '{}',
 expertise text[] not null default '{}',
 languages text[] not null default '{}',
 education jsonb not null default '[]' check(jsonb_typeof(education)='array'),
 experience_years integer check(experience_years between 0 and 80),
 photo_path text,verified boolean not null default false,
 state text not null default 'draft' check(state in ('draft','published','inactive')),
 buffer_minutes integer not null default 0 check(buffer_minutes between 0 and 60),
 created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table mentorship_private.mentor_subjects(
 mentor_id uuid not null references mentorship_private.mentors(id) on delete restrict,
 subject_id uuid not null references public.subjects(id) on delete restrict,
 primary key(mentor_id,subject_id)
);
create table mentorship_private.services(
 id uuid primary key default gen_random_uuid(),
 mentor_id uuid not null references mentorship_private.mentors(id) on delete restrict,
 title text not null check(length(btrim(title)) between 1 and 150),
 description text check(length(description)<=2000),
 duration_minutes integer not null check(duration_minutes between 10 and 180),
 price_paise integer not null check(price_paise between 0 and 10000000),
 active boolean not null default false,
 created_at timestamptz not null default now(),updated_at timestamptz not null default now()
);
create index mentorship_services_mentor on mentorship_private.services(mentor_id);
create table mentorship_private.availability(
 id uuid primary key default gen_random_uuid(),
 mentor_id uuid not null references mentorship_private.mentors(id) on delete restrict,
 weekday integer check(weekday between 1 and 7),
 on_date date,
 start_local time not null,end_local time not null,
 blocked boolean not null default false,
 active boolean not null default true,
 check((weekday is null)<>(on_date is null)),check(start_local<end_local)
);
create index mentorship_availability_mentor on mentorship_private.availability(mentor_id,on_date,weekday) where active;
create table mentorship_private.bookings(
 id uuid primary key default gen_random_uuid(),
 student_id uuid not null references public.profiles(id) on delete restrict,
 mentor_id uuid not null references mentorship_private.mentors(id) on delete restrict,
 service_id uuid not null references mentorship_private.services(id) on delete restrict,
 starts_at timestamptz not null,ends_at timestamptz not null,buffer_minutes integer not null default 0,
 mentor_name text not null,session_title text not null,price_paise integer not null check(price_paise>=0),
 status text not null default 'confirmed' check(status in ('held','confirmed','completed','cancelled','no_show','expired')),
 hold_expires_at timestamptz,
 payment_status text not null default 'not_required' check(payment_status in ('not_required','pending','paid','failed','refunded')),
 paid_paise integer not null default 0 check(paid_paise>=0),
 refund_status text not null default 'not_required' check(refund_status in ('not_required','pending','refunded','failed')),
 meeting_url text,
 notes text check(length(notes)<=1000),
 analytics_consent boolean not null default false,consent_at timestamptz,
 cancelled_reason text,request_id uuid not null,
 created_at timestamptz not null default now(),updated_at timestamptz not null default now(),
 unique(student_id,request_id),
 check(ends_at>starts_at),
 check(status<>'confirmed' or (price_paise=0 and payment_status='not_required') or (payment_status='paid' and paid_paise=price_paise))
);
create index mentorship_booking_mentor on mentorship_private.bookings(mentor_id,starts_at,ends_at) where status in ('confirmed','held');
create index mentorship_booking_student on mentorship_private.bookings(student_id,starts_at);
create table mentorship_private.booking_history(
 id bigint generated always as identity primary key,booking_id uuid not null references mentorship_private.bookings(id) on delete restrict,
 actor uuid,event text not null,details jsonb not null default '{}',created_at timestamptz not null default now()
);
create table mentorship_private.reviews(
 booking_id uuid primary key references mentorship_private.bookings(id) on delete restrict,
 rating integer not null check(rating between 1 and 5),body text check(length(body)<=1000),
 state text not null default 'pending' check(state in ('pending','published','hidden')),
 created_at timestamptz not null default now()
);
-- Financial ledger placeholders: no client writes and no gateway or payouts enabled.
create table mentorship_private.payment_events(
 id uuid primary key default gen_random_uuid(),booking_id uuid not null references mentorship_private.bookings(id) on delete restrict,
 provider text not null,provider_event_id text not null,kind text not null check(kind in ('payment','refund')),
 amount_paise integer not null check(amount_paise>=0),currency text not null default 'INR' check(currency='INR'),
 verified_at timestamptz not null default now(),unique(provider,provider_event_id)
);
create table mentorship_private.earnings(
 booking_id uuid primary key references mentorship_private.bookings(id) on delete restrict,
 gross_paise integer not null check(gross_paise>=0),commission_paise integer not null check(commission_paise>=0 and commission_paise<=gross_paise),
 payout_status text not null default 'unsettled' check(payout_status in ('unsettled','settled','reversed')),created_at timestamptz not null default now()
);
do $$ declare t text;begin foreach t in array array['mentors','mentor_subjects','services','availability','bookings','booking_history','reviews','payment_events','earnings'] loop execute format('alter table mentorship_private.%I enable row level security',t);end loop;end $$;
revoke all on all tables in schema mentorship_private from public,anon,authenticated;
create function mentorship_private.can_read_photo(p_path text) returns boolean language sql stable security definer set search_path='' as $$
select student_admin_private.session_allowed() and (notification_private.is_admin() or exists(select 1 from mentorship_private.mentors m where m.photo_path=p_path and (m.state='published' or exists(select 1 from mentorship_private.bookings b where b.mentor_id=m.id and b.student_id=auth.uid()) or m.account_id=auth.uid())))
$$;
revoke all on function mentorship_private.can_read_photo(text) from public,anon,authenticated;
grant usage on schema mentorship_private to authenticated;
grant execute on function mentorship_private.can_read_photo(text) to authenticated;
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types) values('mentor-photos','mentor-photos',false,2097152,array['image/jpeg','image/png','image/webp']);
create policy "Mentor photo upload" on storage.objects for insert to authenticated with check(bucket_id='mentor-photos' and notification_private.is_admin() and name ~ '^[0-9a-f-]{36}[.](jpg|jpeg|png|webp)$');
create policy "Mentor photo read" on storage.objects for select to authenticated using(bucket_id='mentor-photos' and mentorship_private.can_read_photo(name));
create function public.admin_mentor_save(p_id uuid,p_data jsonb) returns uuid language plpgsql security definer set search_path='' as $$
declare out_id uuid; subject_ids uuid[]; photo text:=nullif(p_data->>'photo_path',''); account uuid:=nullif(p_data->>'account_id','')::uuid;
begin
 perform question_report_private.require_admin();
 if jsonb_typeof(p_data) is distinct from 'object' then raise exception 'Invalid mentor' using errcode='22023';end if;
 if account is not null and not exists(select 1 from auth.users u where u.id=account and not u.is_anonymous and coalesce(u.raw_app_meta_data->>'role','student')<>'admin') then raise exception 'Invalid mentor account' using errcode='22023';end if;
 if photo is not null and not exists(select 1 from storage.objects o where o.bucket_id='mentor-photos' and o.name=photo and o.archived_at is null and not coalesce(o.is_delete_marker,false) and o.metadata->>'mimetype' in ('image/jpeg','image/png','image/webp') and case when o.metadata->>'size' ~ '^[0-9]{1,9}$' then (o.metadata->>'size')::bigint between 1 and 2097152 else false end) then raise exception 'Invalid profile photo' using errcode='22023';end if;
 select coalesce(array_agg(distinct x::uuid),'{}') into subject_ids from jsonb_array_elements_text(coalesce(p_data->'subject_ids','[]')) x;
 if cardinality(subject_ids)>100 or exists(select 1 from unnest(subject_ids) x where not exists(select 1 from public.subjects s where s.id=x)) then raise exception 'Invalid subjects' using errcode='22023';end if;
 if p_id is not null then perform pg_advisory_xact_lock(hashtextextended('mentor:'||p_id::text,0));if not exists(select 1 from mentorship_private.mentors where id=p_id) then raise exception 'Mentor missing' using errcode='P0002';end if;end if;
 insert into mentorship_private.mentors(id,account_id,name,headline,bio,qualifications,expertise,languages,education,experience_years,photo_path,verified,buffer_minutes)
 values(coalesce(p_id,gen_random_uuid()),account,btrim(p_data->>'name'),nullif(p_data->>'headline',''),nullif(p_data->>'bio',''),array(select jsonb_array_elements_text(coalesce(p_data->'qualifications','[]'))),array(select jsonb_array_elements_text(coalesce(p_data->'expertise','[]'))),array(select jsonb_array_elements_text(coalesce(p_data->'languages','[]'))),coalesce(p_data->'education','[]'),(p_data->>'experience_years')::int,photo,coalesce((p_data->>'verified')::boolean,false),coalesce((p_data->>'buffer_minutes')::int,0))
 on conflict(id) do update set account_id=excluded.account_id,name=excluded.name,headline=excluded.headline,bio=excluded.bio,qualifications=excluded.qualifications,expertise=excluded.expertise,languages=excluded.languages,education=excluded.education,experience_years=excluded.experience_years,photo_path=excluded.photo_path,verified=excluded.verified,buffer_minutes=excluded.buffer_minutes,updated_at=now() returning id into out_id;
 delete from mentorship_private.mentor_subjects where mentor_id=out_id and not(subject_id=any(subject_ids));
 insert into mentorship_private.mentor_subjects(mentor_id,subject_id) select out_id,x from unnest(subject_ids) x on conflict do nothing;
 insert into public.admin_audit_logs(admin_id,action,entity_type,entity_id,details) values(auth.uid(),'mentor_saved','mentor',out_id,'{}');
 return out_id;
end $$;
create function public.admin_mentor_state(p_id uuid,p_state text) returns boolean language plpgsql security definer set search_path='' as $$
begin
 perform question_report_private.require_admin();
 perform pg_advisory_xact_lock(hashtextextended('mentor:'||p_id::text,0));
 if p_state is null or p_state not in ('draft','published','inactive') then raise exception 'Invalid state' using errcode='22023';end if;
 if p_state='published' and not exists(select 1 from mentorship_private.services where mentor_id=p_id and active) then raise exception 'Add an active session type first' using errcode='22023';end if;
 update mentorship_private.mentors set state=p_state,updated_at=now() where id=p_id;
 if not found then return false;end if;
 insert into public.admin_audit_logs(admin_id,action,entity_type,entity_id,details) values(auth.uid(),'mentor_state','mentor',p_id,jsonb_build_object('state',p_state));
 return true;
end $$;
create function public.admin_mentor_service_save(p_id uuid,p_mentor_id uuid,p_data jsonb) returns uuid language plpgsql security definer set search_path='' as $$
declare out_id uuid;
begin
 perform question_report_private.require_admin();
 perform pg_advisory_xact_lock(hashtextextended('mentor:'||p_mentor_id::text,0));
 if p_id is not null and not exists(select 1 from mentorship_private.services where id=p_id and mentor_id=p_mentor_id) then raise exception 'Session type not found' using errcode='P0002';end if;
 insert into mentorship_private.services(id,mentor_id,title,description,duration_minutes,price_paise,active) values(coalesce(p_id,gen_random_uuid()),p_mentor_id,btrim(p_data->>'title'),nullif(p_data->>'description',''),(p_data->>'duration_minutes')::int,(p_data->>'price_paise')::int,coalesce((p_data->>'active')::boolean,false))
 on conflict(id) do update set title=excluded.title,description=excluded.description,duration_minutes=excluded.duration_minutes,price_paise=excluded.price_paise,active=excluded.active,updated_at=now() returning id into out_id;
 insert into public.admin_audit_logs(admin_id,action,entity_type,entity_id,details) values(auth.uid(),'mentor_service_saved','mentor_service',out_id,jsonb_build_object('mentor_id',p_mentor_id));
 return out_id;
end $$;
create function public.admin_mentor_availability_save(p_id uuid,p_mentor_id uuid,p_data jsonb) returns uuid language plpgsql security definer set search_path='' as $$
declare out_id uuid;
begin
 perform question_report_private.require_admin();
 perform pg_advisory_xact_lock(hashtextextended('mentor:'||p_mentor_id::text,0));
 if p_id is not null and not exists(select 1 from mentorship_private.availability where id=p_id and mentor_id=p_mentor_id) then raise exception 'Availability not found' using errcode='P0002';end if;
 insert into mentorship_private.availability(id,mentor_id,weekday,on_date,start_local,end_local,blocked,active) values(coalesce(p_id,gen_random_uuid()),p_mentor_id,(p_data->>'weekday')::int,(p_data->>'on_date')::date,(p_data->>'start_local')::time,(p_data->>'end_local')::time,coalesce((p_data->>'blocked')::boolean,false),coalesce((p_data->>'active')::boolean,true))
 on conflict(id) do update set weekday=excluded.weekday,on_date=excluded.on_date,start_local=excluded.start_local,end_local=excluded.end_local,blocked=excluded.blocked,active=excluded.active returning id into out_id;
 insert into public.admin_audit_logs(admin_id,action,entity_type,entity_id,details) values(auth.uid(),'mentor_availability_saved','mentor_availability',out_id,jsonb_build_object('mentor_id',p_mentor_id));
 return out_id;
end $$;
create function public.admin_mentor_list(p_page integer default 1) returns jsonb language plpgsql security definer set search_path='' as $$
begin
 perform question_report_private.require_admin();
 return coalesce((select jsonb_agg(to_jsonb(x)) from (select m.*,coalesce((select jsonb_agg(subject_id) from mentorship_private.mentor_subjects where mentor_id=m.id),'[]') subject_ids,coalesce((select jsonb_agg(to_jsonb(s)) from mentorship_private.services s where s.mentor_id=m.id),'[]') services,coalesce((select jsonb_agg(to_jsonb(a)) from mentorship_private.availability a where a.mentor_id=m.id),'[]') availability from mentorship_private.mentors m order by created_at desc,id limit 50 offset (least(greatest(coalesce(p_page,1),1),1000000)::bigint-1)*50) x),'[]');
end $$;
create function public.student_mentor_catalog(p_search text default null,p_subject_id uuid default null,p_page integer default 1) returns jsonb language plpgsql security definer set search_path='' as $$
begin
 perform question_report_private.require_student();
 return coalesce((select jsonb_agg(to_jsonb(x)) from (
 select m.id,m.name,m.headline,m.bio,m.qualifications,m.expertise,m.languages,m.education,m.experience_years,m.photo_path,m.verified,
 coalesce((select jsonb_agg(s.name order by s.name) from mentorship_private.mentor_subjects ms join public.subjects s on s.id=ms.subject_id where ms.mentor_id=m.id),'[]') subjects,
 (select round(avg(r.rating),1) from mentorship_private.reviews r join mentorship_private.bookings b on b.id=r.booking_id where b.mentor_id=m.id and r.state='published') rating,
 (select count(*) from mentorship_private.reviews r join mentorship_private.bookings b on b.id=r.booking_id where b.mentor_id=m.id and r.state='published') review_count,
 (select count(*) from mentorship_private.bookings b where b.mentor_id=m.id and b.status='completed') completed_sessions,
 coalesce((select jsonb_agg(jsonb_build_object('id',s.id,'title',s.title,'description',s.description,'durationMinutes',s.duration_minutes,'pricePaise',s.price_paise,'booking_enabled',s.price_paise=0) order by s.title) from mentorship_private.services s where s.mentor_id=m.id and s.active),'[]') sessions
 from mentorship_private.mentors m where m.state='published' and (p_search is null or m.name ilike '%'||left(p_search,100)||'%' or m.headline ilike '%'||left(p_search,100)||'%') and (p_subject_id is null or exists(select 1 from mentorship_private.mentor_subjects ms where ms.mentor_id=m.id and ms.subject_id=p_subject_id)) order by m.name,m.id limit 50 offset (least(greatest(coalesce(p_page,1),1),1000000)::bigint-1)*50
 ) x),'[]');
end $$;
revoke all on function public.admin_mentor_save(uuid,jsonb),public.admin_mentor_state(uuid,text),public.admin_mentor_service_save(uuid,uuid,jsonb),public.admin_mentor_availability_save(uuid,uuid,jsonb),public.admin_mentor_list(integer),public.student_mentor_catalog(text,uuid,integer) from public,anon,authenticated;
grant execute on function public.admin_mentor_save(uuid,jsonb),public.admin_mentor_state(uuid,text),public.admin_mentor_service_save(uuid,uuid,jsonb),public.admin_mentor_availability_save(uuid,uuid,jsonb),public.admin_mentor_list(integer),public.student_mentor_catalog(text,uuid,integer) to authenticated;

