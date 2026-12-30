create schema support_private;
revoke all on schema support_private from public,anon,authenticated;
create table support_private.attachments(
 id uuid primary key default gen_random_uuid(),
 student_id uuid not null references public.profiles(id) on delete restrict,
 kind text not null check(kind in ('ticket','feedback')),
 path text not null unique,
 expires_at timestamptz not null default now()+interval '20 minutes',
 created_at timestamptz not null default now(),
 attached_at timestamptz
);
create index support_attachments_student on support_private.attachments(student_id,created_at);
create table support_private.tickets(
 id uuid primary key default gen_random_uuid(),
 ticket_number bigint generated always as identity unique,
 student_id uuid not null references public.profiles(id) on delete restrict,
 request_id uuid not null,
 category text not null check(category in ('technical','account','test','mentorship','payment','other')),
 subject text not null check(length(btrim(subject)) between 1 and 150),
 description text not null check(length(btrim(description)) between 1 and 3000),
 exam_id uuid references public.exams(id) on delete restrict,
 attachment_id uuid unique references support_private.attachments(id) on delete restrict,
 status text not null default 'open' check(status in ('open','in_progress','resolved')),
 resolution text check(length(btrim(resolution)) between 1 and 1000),
 resolved_at timestamptz,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 unique(student_id,request_id),
 check((status='resolved')=(resolved_at is not null and resolution is not null))
);
create index support_tickets_student on support_private.tickets(student_id,created_at desc);
create index support_tickets_status on support_private.tickets(status,created_at desc);
create table support_private.feedback(
 id uuid primary key default gen_random_uuid(),
 student_id uuid not null references public.profiles(id) on delete restrict,
 request_id uuid not null,
 category text not null check(category in ('general','suggestion','content','usability','other')),
 rating integer not null check(rating between 1 and 5),
 body text check(length(body)<=2000),
 exam_id uuid references public.exams(id) on delete restrict,
 attachment_id uuid unique references support_private.attachments(id) on delete restrict,
 status text not null default 'new' check(status in ('new','reviewed','planned','implemented','archived')),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 unique(student_id,request_id)
);
create index support_feedback_student on support_private.feedback(student_id,created_at desc);
create index support_feedback_status on support_private.feedback(status,created_at desc);
create table support_private.admin_notes(
 id uuid primary key default gen_random_uuid(),
 ticket_id uuid references support_private.tickets(id) on delete restrict,
 feedback_id uuid references support_private.feedback(id) on delete restrict,
 author_id uuid not null,
 body text not null check(length(btrim(body)) between 1 and 2000),
 created_at timestamptz not null default now(),
 check((ticket_id is null)<>(feedback_id is null))
);
alter table support_private.attachments enable row level security;
alter table support_private.tickets enable row level security;
alter table support_private.feedback enable row level security;
alter table support_private.admin_notes enable row level security;
revoke all on all tables in schema support_private from public,anon,authenticated;
create function support_private.can_upload(p_path text) returns boolean language sql stable security definer set search_path='' as $$
 select student_admin_private.session_allowed() and exists(select 1 from support_private.attachments a where a.path=p_path and a.student_id=auth.uid() and a.attached_at is null and a.expires_at>now())
$$;
create function support_private.can_read(p_path text) returns boolean language sql stable security definer set search_path='' as $$
 select student_admin_private.session_allowed() and exists(select 1 from support_private.attachments a where a.path=p_path and (a.student_id=auth.uid() or (a.attached_at is not null and notification_private.is_admin())))
$$;
revoke all on function support_private.can_upload(text),support_private.can_read(text) from public,anon,authenticated;
grant usage on schema support_private to authenticated;
grant execute on function support_private.can_upload(text),support_private.can_read(text) to authenticated;
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types) values('support-screenshots','support-screenshots',false,2097152,array['image/jpeg','image/png','image/webp']);
create policy "Support screenshot upload reservation" on storage.objects for insert to authenticated with check(bucket_id='support-screenshots' and support_private.can_upload(name));
create policy "Support screenshot owner and admin read" on storage.objects for select to authenticated using(bucket_id='support-screenshots' and support_private.can_read(name));
create policy "Support screenshot read isolation" on storage.objects as restrictive for select to authenticated using(bucket_id<>'support-screenshots' or support_private.can_read(name));
create policy "Support screenshot insert isolation" on storage.objects as restrictive for insert to authenticated with check(bucket_id<>'support-screenshots' or support_private.can_upload(name));
create policy "Support screenshot immutable update" on storage.objects as restrictive for update to authenticated using(bucket_id<>'support-screenshots') with check(bucket_id<>'support-screenshots');
create policy "Support screenshot immutable delete" on storage.objects as restrictive for delete to authenticated using(bucket_id<>'support-screenshots');
create function public.student_support_prepare_attachment(p_kind text,p_extension text) returns jsonb language plpgsql security definer set search_path='' as $$
declare s uuid:=question_report_private.require_student(); aid uuid:=gen_random_uuid(); ext text:=lower(p_extension); pathname text;
begin
 if p_kind is null or p_kind not in ('ticket','feedback') or ext is null or ext not in ('jpg','jpeg','png','webp') then raise exception 'Invalid attachment format' using errcode='22023';end if;
 perform pg_advisory_xact_lock(hashtextextended('support:'||s::text,0));
 if (select count(*) from support_private.attachments a where a.student_id=s and a.created_at>now()-interval '24 hours')>=5 then raise exception 'Daily screenshot limit reached' using errcode='54000';end if;
 pathname:=s::text||'/'||aid::text||'.'||ext;
 insert into support_private.attachments(id,student_id,kind,path) values(aid,s,p_kind,pathname);
 return jsonb_build_object('id',aid,'bucket','support-screenshots','path',pathname,'expires_at',now()+interval '20 minutes');
end $$;
create function support_private.attach(p_id uuid,p_student uuid,p_kind text) returns void language plpgsql security definer set search_path='' as $$
declare a support_private.attachments%rowtype;
begin
 if p_id is null then return;end if;
 select * into a from support_private.attachments where id=p_id and student_id=p_student and kind=p_kind and attached_at is null and expires_at>now() for update;
 if not found then raise exception 'Attachment unavailable' using errcode='22023';end if;
 if not exists(select 1 from storage.objects o where o.bucket_id='support-screenshots' and o.name=a.path and o.archived_at is null and not coalesce(o.is_delete_marker,false) and o.owner_id=p_student::text and o.metadata->>'mimetype' in ('image/jpeg','image/png','image/webp') and case when o.metadata->>'size' ~ '^[0-9]{1,9}$' then (o.metadata->>'size')::bigint between 1 and 2097152 else false end) then raise exception 'Screenshot missing or invalid' using errcode='22023';end if;
 update support_private.attachments set attached_at=now() where id=p_id;
end $$;
create function support_private.check_exam(p_student uuid,p_exam uuid) returns void language plpgsql stable security definer set search_path='' as $$
begin
 if p_exam is not null and not exists(select 1 from public.student_exam_preferences p where p.student_id=p_student and p.exam_id=p_exam) then raise exception 'Exam not in student preferences' using errcode='22023';end if;
end $$;
revoke all on function support_private.attach(uuid,uuid,text),support_private.check_exam(uuid,uuid) from public,anon,authenticated;
create function public.student_support_ticket_create(p_request_id uuid,p_category text,p_subject text,p_description text,p_exam_id uuid default null,p_attachment_id uuid default null) returns jsonb language plpgsql security definer set search_path='' as $$
declare s uuid:=question_report_private.require_student();t support_private.tickets%rowtype;sub text:=btrim(p_subject);descr text:=btrim(p_description);
begin
 if p_request_id is null or p_category is null or p_category not in ('technical','account','test','mentorship','payment','other') or length(coalesce(sub,'')) not between 1 and 150 or length(coalesce(descr,'')) not between 1 and 3000 then raise exception 'Invalid ticket' using errcode='22023';end if;
 perform pg_advisory_xact_lock(hashtextextended('support:'||s::text,0));
 select * into t from support_private.tickets where student_id=s and request_id=p_request_id;
 if found then
 if t.category<>p_category or t.subject<>sub or t.description<>descr or t.exam_id is distinct from p_exam_id or t.attachment_id is distinct from p_attachment_id then raise exception 'Request ID already used' using errcode='22023';end if;
 return jsonb_build_object('id',t.id,'ticket_number','MB-'||lpad(t.ticket_number::text,greatest(6,length(t.ticket_number::text)),'0'),'duplicate',true);
 end if;
 select * into t from support_private.tickets x where x.student_id=s and x.category=p_category and x.subject=sub and x.description=descr and x.exam_id is not distinct from p_exam_id and x.status<>'resolved' and x.created_at>now()-interval '24 hours' order by x.created_at desc limit 1;
 if found then return jsonb_build_object('id',t.id,'ticket_number','MB-'||lpad(t.ticket_number::text,greatest(6,length(t.ticket_number::text)),'0'),'duplicate',true);end if;
 if (select count(*) from support_private.tickets x where x.student_id=s and x.created_at>now()-interval '24 hours')>=5 then raise exception 'Daily ticket limit reached' using errcode='54000';end if;
 perform support_private.check_exam(s,p_exam_id);
 perform support_private.attach(p_attachment_id,s,'ticket');
 insert into support_private.tickets(student_id,request_id,category,subject,description,exam_id,attachment_id) values(s,p_request_id,p_category,sub,descr,p_exam_id,p_attachment_id) returning * into t;
 return jsonb_build_object('id',t.id,'ticket_number','MB-'||lpad(t.ticket_number::text,greatest(6,length(t.ticket_number::text)),'0'),'duplicate',false);
end $$;
create function public.student_feedback_submit(p_request_id uuid,p_category text,p_rating integer,p_body text default null,p_exam_id uuid default null,p_attachment_id uuid default null) returns uuid language plpgsql security definer set search_path='' as $$
declare s uuid:=question_report_private.require_student();f support_private.feedback%rowtype;msg text:=nullif(btrim(p_body),'');
begin
 if p_request_id is null or p_category is null or p_category not in ('general','suggestion','content','usability','other') or p_rating is null or p_rating not between 1 and 5 or length(coalesce(msg,''))>2000 then raise exception 'Invalid feedback' using errcode='22023';end if;
 perform pg_advisory_xact_lock(hashtextextended('support:'||s::text,0));
 select * into f from support_private.feedback where student_id=s and request_id=p_request_id;
 if found then if f.category<>p_category or f.rating<>p_rating or f.body is distinct from msg or f.exam_id is distinct from p_exam_id or f.attachment_id is distinct from p_attachment_id then raise exception 'Request ID already used' using errcode='22023';end if;return f.id;end if;
 select * into f from support_private.feedback x where x.student_id=s and x.category=p_category and x.rating=p_rating and x.body is not distinct from msg and x.exam_id is not distinct from p_exam_id and x.created_at>now()-interval '24 hours' order by x.created_at desc limit 1;
 if found then return f.id;end if;
 if (select count(*) from support_private.feedback x where x.student_id=s and x.created_at>now()-interval '24 hours')>=3 then raise exception 'Daily feedback limit reached' using errcode='54000';end if;
 perform support_private.check_exam(s,p_exam_id);perform support_private.attach(p_attachment_id,s,'feedback');
 insert into support_private.feedback(student_id,request_id,category,rating,body,exam_id,attachment_id) values(s,p_request_id,p_category,p_rating,msg,p_exam_id,p_attachment_id) returning * into f;
 return f.id;
end $$;
create function public.student_support_tickets(p_page integer default 1) returns jsonb language plpgsql security definer set search_path='' as $$
declare s uuid:=question_report_private.require_student();
begin
 return coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at desc,x.id) from (select t.id,'MB-'||lpad(t.ticket_number::text,greatest(6,length(t.ticket_number::text)),'0') ticket_number,t.category,t.subject,t.description,t.exam_id,a.path attachment_path,t.status,t.resolution,t.resolved_at,t.created_at,t.updated_at from support_private.tickets t left join support_private.attachments a on a.id=t.attachment_id where t.student_id=s order by t.created_at desc,t.id limit 50 offset (least(greatest(coalesce(p_page,1),1),1000000)::bigint-1)*50) x),'[]');
end $$;
create function public.admin_support_list(p_kind text,p_search text default null,p_status text default null,p_category text default null,p_exam_id uuid default null,p_student_id uuid default null,p_rating integer default null,p_from timestamptz default null,p_to timestamptz default null,p_page integer default 1,p_size integer default 50) returns jsonb language plpgsql security definer set search_path='' as $$
declare n integer:=least(greatest(coalesce(p_size,50),1),200);sk bigint:=(least(greatest(coalesce(p_page,1),1),1000000)::bigint-1)*n;query_text text:=nullif(left(btrim(p_search),150),'');result jsonb;
begin
 perform question_report_private.require_admin();
 if p_kind='ticket' then
 with filtered as (select t.id,'MB-'||lpad(t.ticket_number::text,greatest(6,length(t.ticket_number::text)),'0') ticket_number,t.student_id,p.full_name student_name,u.email student_email,t.category,t.subject,t.description,t.exam_id,e.name exam_name,a.path attachment_path,t.status,t.resolution,t.resolved_at,t.created_at,t.updated_at from support_private.tickets t join public.profiles p on p.id=t.student_id join auth.users u on u.id=t.student_id left join public.exams e on e.id=t.exam_id left join support_private.attachments a on a.id=t.attachment_id where (p_status is null or t.status=p_status) and (p_category is null or t.category=p_category) and (p_exam_id is null or t.exam_id=p_exam_id) and (p_student_id is null or t.student_id=p_student_id) and (p_from is null or t.created_at>=p_from) and (p_to is null or t.created_at<p_to) and (query_text is null or t.subject ilike '%'||query_text||'%' or t.description ilike '%'||query_text||'%' or p.full_name ilike '%'||query_text||'%' or u.email ilike '%'||query_text||'%' or 'MB-'||lpad(t.ticket_number::text,greatest(6,length(t.ticket_number::text)),'0') ilike '%'||query_text||'%')), page as (select * from filtered order by created_at desc,id limit n offset sk)
 select jsonb_build_object('total',(select count(*) from filtered),'rows',coalesce((select jsonb_agg(to_jsonb(page) order by created_at desc,id) from page),'[]')) into result;
 elsif p_kind='feedback' then
 with filtered as (select f.id,f.student_id,p.full_name student_name,u.email student_email,f.category,f.rating,f.body,f.exam_id,e.name exam_name,a.path attachment_path,f.status,f.created_at,f.updated_at from support_private.feedback f join public.profiles p on p.id=f.student_id join auth.users u on u.id=f.student_id left join public.exams e on e.id=f.exam_id left join support_private.attachments a on a.id=f.attachment_id where (p_status is null or f.status=p_status) and (p_category is null or f.category=p_category) and (p_exam_id is null or f.exam_id=p_exam_id) and (p_student_id is null or f.student_id=p_student_id) and (p_rating is null or f.rating=p_rating) and (p_from is null or f.created_at>=p_from) and (p_to is null or f.created_at<p_to) and (query_text is null or f.body ilike '%'||query_text||'%' or p.full_name ilike '%'||query_text||'%' or u.email ilike '%'||query_text||'%')), page as (select * from filtered order by created_at desc,id limit n offset sk)
 select jsonb_build_object('total',(select count(*) from filtered),'rows',coalesce((select jsonb_agg(to_jsonb(page) order by created_at desc,id) from page),'[]')) into result;
 else raise exception 'Invalid support type' using errcode='22023';end if;
 return result;
end $$;
create function public.admin_support_notes(p_kind text,p_id uuid,p_body text default null) returns jsonb language plpgsql security definer set search_path='' as $$
declare tid uuid;fid uuid;
begin
 perform question_report_private.require_admin();
 if p_kind='ticket' and exists(select 1 from support_private.tickets where id=p_id) then tid:=p_id;
 elsif p_kind='feedback' and exists(select 1 from support_private.feedback where id=p_id) then fid:=p_id;
 else raise exception 'Record unavailable' using errcode='P0002';end if;
 if p_body is not null then
 insert into support_private.admin_notes(ticket_id,feedback_id,author_id,body) values(tid,fid,auth.uid(),btrim(p_body));
 insert into public.admin_audit_logs(admin_id,action,entity_type,entity_id,details) values(auth.uid(),'support_internal_note_added',p_kind,p_id,'{}');
 end if;
 return coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at desc,x.id) from (select id,author_id,body,created_at from support_private.admin_notes where ticket_id=tid or feedback_id=fid order by created_at desc,id limit 100) x),'[]');
end $$;
create function public.admin_support_ticket_status(p_id uuid,p_status text,p_resolution text default null) returns boolean language plpgsql security definer set search_path='' as $$
declare t support_private.tickets%rowtype;res text:=nullif(btrim(p_resolution),'');
begin
 perform question_report_private.require_admin();
 if p_status is null or p_status not in ('open','in_progress','resolved') then raise exception 'Invalid ticket status' using errcode='22023';end if;
 select * into t from support_private.tickets where id=p_id for update;
 if not found then return false;end if;
 if t.status='resolved' then if p_status='resolved' and (res is null or res=t.resolution) then return true;end if;raise exception 'Resolved ticket is final' using errcode='22023';end if;
 if t.status=p_status then return true;end if;
 if p_status='resolved' and length(coalesce(res,'')) not between 1 and 1000 then raise exception 'Resolution message required' using errcode='22023';end if;
 update support_private.tickets set status=p_status,resolution=case when p_status='resolved' then res end,resolved_at=case when p_status='resolved' then now() end,updated_at=now() where id=p_id;
 if p_status='resolved' then
 insert into notification_private.messages(title,body,category,channels,audience,recipients,state,publish_at,action_label,action_path,event_key)
 values('Your support ticket has been resolved',res,'support',array['inapp','push'],'individual',array[t.student_id],'published',now(),'Open Mock Buddy','/dashboard','support-ticket-resolved:'||t.id::text) on conflict(event_key) do nothing;
 end if;
 insert into public.admin_audit_logs(admin_id,action,entity_type,entity_id,details) values(auth.uid(),'support_ticket_status','ticket',p_id,jsonb_build_object('from',t.status,'to',p_status));
 return true;
end $$;
create function public.admin_feedback_status(p_id uuid,p_status text,p_notify boolean default false) returns boolean language plpgsql security definer set search_path='' as $$
declare f support_private.feedback%rowtype;
begin
 perform question_report_private.require_admin();
 if p_status is null or p_status not in ('new','reviewed','planned','implemented','archived') then raise exception 'Invalid feedback status' using errcode='22023';end if;
 select * into f from support_private.feedback where id=p_id for update;
 if not found then return false;end if;
 if f.status<>p_status then
 update support_private.feedback set status=p_status,updated_at=now() where id=p_id;
 insert into public.admin_audit_logs(admin_id,action,entity_type,entity_id,details) values(auth.uid(),'feedback_status','feedback',p_id,jsonb_build_object('from',f.status,'to',p_status));
 end if;
 if p_status='implemented' and coalesce(p_notify,false) then
 insert into notification_private.messages(title,body,category,channels,audience,recipients,state,publish_at,event_key)
 values('Your feedback helped improve Mock Buddy','An improvement based on your feedback has been implemented. Thank you!','support',array['inapp','push'],'individual',array[f.student_id],'published',now(),'feedback-implemented:'||f.id::text) on conflict(event_key) do nothing;
 end if;
 return true;
end $$;
create function public.admin_support_summary() returns jsonb language plpgsql security definer set search_path='' as $$
begin
 perform question_report_private.require_admin();
 return jsonb_build_object('tickets_total',(select count(*) from support_private.tickets),'tickets_open',(select count(*) from support_private.tickets where status='open'),'tickets_in_progress',(select count(*) from support_private.tickets where status='in_progress'),'tickets_resolved',(select count(*) from support_private.tickets where status='resolved'),'feedback_total',(select count(*) from support_private.feedback),'feedback_new',(select count(*) from support_private.feedback where status='new'),'feedback_implemented',(select count(*) from support_private.feedback where status='implemented'),'average_rating',(select round(avg(rating),2) from support_private.feedback),'rating_distribution',(select jsonb_object_agg(x.rating,x.n) from (select r.rating,count(f.id) n from generate_series(1,5) r(rating) left join support_private.feedback f on f.rating=r.rating group by r.rating) x));
end $$;
-- Explicitly revoke all default access; guarded APIs only.
revoke all on function public.student_support_prepare_attachment(text,text),public.student_support_ticket_create(uuid,text,text,text,uuid,uuid),public.student_feedback_submit(uuid,text,integer,text,uuid,uuid),public.student_support_tickets(integer),public.admin_support_list(text,text,text,text,uuid,uuid,integer,timestamptz,timestamptz,integer,integer),public.admin_support_notes(text,uuid,text),public.admin_support_ticket_status(uuid,text,text),public.admin_feedback_status(uuid,text,boolean),public.admin_support_summary() from public,anon,authenticated;
grant execute on function public.student_support_prepare_attachment(text,text),public.student_support_ticket_create(uuid,text,text,text,uuid,uuid),public.student_feedback_submit(uuid,text,integer,text,uuid,uuid),public.student_support_tickets(integer),public.admin_support_list(text,text,text,text,uuid,uuid,integer,timestamptz,timestamptz,integer,integer),public.admin_support_notes(text,uuid,text),public.admin_support_ticket_status(uuid,text,text),public.admin_feedback_status(uuid,text,boolean),public.admin_support_summary() to authenticated;

