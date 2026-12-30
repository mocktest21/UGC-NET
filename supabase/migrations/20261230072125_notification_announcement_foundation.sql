create schema notification_private;
revoke all on schema notification_private from public,anon,authenticated;
create table notification_private.messages(
 id uuid primary key default gen_random_uuid(),
 title text not null check(length(title)<=150),
 body text not null default '' check(length(body)<=2000),
 category text not null default 'announcement' check(category in ('announcement','exam','content','live','result','practice','report','account','mentorship','support')),
 channels text[] not null default array['inapp'] check(cardinality(channels)>0 and channels <@ array['inapp','popup','push','dashboard']::text[]),
 priority text not null default 'normal' check(priority in ('normal','important','urgent')),
 audience text not null default 'all' check(audience in ('all','exam','paper','subject','individual')),
 target_id uuid,
 recipients uuid[] not null default '{}'::uuid[],
 image_path text,
 image_alt text check(length(image_alt)<=250),
 action_label text check(length(action_label)<=60),
 action_path text check(action_path is null or (length(action_path)<=300 and action_path ~ '^/[A-Za-z0-9_/-]+([?][A-Za-z0-9_=&%.-]+)?$' and action_path not like '//%' and action_path not like '/admin%' and action_path not like '/auth%')),
 popup_frequency text not null default 'once' check(popup_frequency in ('once','daily','ack')),
 pinned boolean not null default false,
 state text not null default 'draft' check(state in ('draft','published','archived')),
 publish_at timestamptz,
 expires_at timestamptz,
 created_by uuid,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 event_key text unique,
 source_attempt_id uuid,
 check(length(btrim(title))+length(btrim(body))>0 or image_path is not null),
 check(expires_at is null or publish_at is null or expires_at>publish_at),
 check((audience='all' and target_id is null and cardinality(recipients)=0) or (audience in ('exam','paper','subject') and target_id is not null and cardinality(recipients)=0) or (audience='individual' and target_id is null and cardinality(recipients) between 1 and 1000)),
 check((action_label is null)=(action_path is null))
);
create index notification_messages_visible on notification_private.messages(state,publish_at,expires_at);
create table notification_private.receipts(
 message_id uuid not null references notification_private.messages(id) on delete cascade,
 student_id uuid not null references public.profiles(id) on delete cascade,
 read_at timestamptz,viewed_at timestamptz,popup_at timestamptz,dismissed_at timestamptz,acknowledged_at timestamptz,clicked_at timestamptz,
 popup_count integer not null default 0,
 primary key(message_id,student_id)
);
create index notification_receipts_student on notification_private.receipts(student_id,message_id);
create table notification_private.preferences(
 student_id uuid primary key references public.profiles(id) on delete cascade,
 push_enabled boolean not null default false,
 exam_enabled boolean not null default true,
 live_enabled boolean not null default true,
 practice_enabled boolean not null default false,
 content_enabled boolean not null default true
);
create table notification_private.devices(
 id uuid primary key default gen_random_uuid(),
 student_id uuid not null references public.profiles(id) on delete cascade,
 endpoint text not null unique check(length(endpoint)<=2048),
 p256dh text not null,auth_key text not null,
 active boolean not null default true,
 updated_at timestamptz not null default now()
);
create index notification_devices_student on notification_private.devices(student_id) where active;
create table notification_private.push_queue(
 id bigint generated always as identity primary key,
 message_id uuid not null references notification_private.messages(id) on delete cascade,
 device_id uuid not null references notification_private.devices(id) on delete cascade,
 status text not null default 'pending' check(status in ('pending','sending','sent','failed','cancelled')),
 attempts integer not null default 0,
 next_at timestamptz not null default now(),lease_until timestamptz,last_error text,
 created_at timestamptz not null default now(),
 unique(message_id,device_id)
);
create index notification_queue_due on notification_private.push_queue(status,next_at);
create table notification_private.seen_events(event_key text primary key,created_at timestamptz not null default now());
alter table notification_private.messages enable row level security;
alter table notification_private.receipts enable row level security;
alter table notification_private.preferences enable row level security;
alter table notification_private.devices enable row level security;
alter table notification_private.push_queue enable row level security;
alter table notification_private.seen_events enable row level security;
revoke all on all tables in schema notification_private from public,anon,authenticated;
create function notification_private.matches(m notification_private.messages,s uuid) returns boolean language sql stable security definer set search_path='' as $$
 select case m.audience
 when 'all' then true
 when 'individual' then s=any(m.recipients)
 when 'exam' then exists(select 1 from public.student_exam_preferences p where p.student_id=s and p.exam_id=m.target_id)
 when 'paper' then exists(select 1 from public.student_exam_preferences p join public.papers x on x.exam_id=p.exam_id where p.student_id=s and x.id=m.target_id and (x.is_compulsory or exists(select 1 from public.subjects t where t.id=p.selected_subject_id and t.paper_id=x.id)))
 when 'subject' then exists(select 1 from public.student_exam_preferences p where p.student_id=s and p.selected_subject_id=m.target_id)
 else false end
$$;
create function notification_private.visible(m notification_private.messages,s uuid) returns boolean language sql stable security definer set search_path='' as $$
 select m.state='published' and m.publish_at<=now() and (m.expires_at is null or m.expires_at>now())
 and notification_private.matches(m,s)
 and exists(select 1 from auth.users u where u.id=s and coalesce(u.raw_app_meta_data->>'role','student')='student' and not u.is_anonymous and (u.banned_until is null or u.banned_until<=now()))
 and (m.source_attempt_id is null or exists(select 1 from public.test_attempts a join public.tests t on t.id=a.test_id where a.id=m.source_attempt_id and a.student_id=s and a.status in ('submitted','auto_submitted') and (t.mode='practice' or (t.status='published' and a.result_published_at<=now() and (t.result_visibility in ('immediate','after_submission','manual') or (t.result_visibility='after_window' and t.ends_at<=now()))))))
 and coalesce((select case m.category when 'exam' then p.exam_enabled when 'live' then p.live_enabled when 'practice' then p.practice_enabled when 'content' then p.content_enabled else true end from notification_private.preferences p where p.student_id=s),m.category<>'practice')
$$;
create function notification_private.payload(m notification_private.messages,r notification_private.receipts) returns jsonb language sql stable set search_path='' as $$
 select jsonb_build_object('id',m.id,'title',m.title,'body',m.body,'category',m.category,'priority',m.priority,'channels',m.channels,'image_path',m.image_path,'image_alt',m.image_alt,'action_label',m.action_label,'action_path',m.action_path,'pinned',m.pinned,'publish_at',m.publish_at,'expires_at',m.expires_at,'read_at',r.read_at,'viewed_at',r.viewed_at,'dismissed_at',r.dismissed_at,'acknowledged_at',r.acknowledged_at)
$$;
create function notification_private.is_admin() returns boolean language sql stable security definer set search_path='' as $$
 select student_admin_private.session_allowed() and exists(select 1 from auth.users u where u.id=auth.uid() and u.raw_app_meta_data->>'role'='admin')
$$;
create function notification_private.can_read_image(p_name text) returns boolean language sql stable security definer set search_path='' as $$
 select student_admin_private.session_allowed() and (notification_private.is_admin() or exists(select 1 from notification_private.messages m where m.image_path=p_name and notification_private.visible(m,auth.uid())))
$$;
revoke all on all functions in schema notification_private from public,anon,authenticated;
grant usage on schema notification_private to authenticated;
grant execute on function notification_private.is_admin(),notification_private.can_read_image(text) to authenticated;
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types) values('announcement-images','announcement-images',false,2097152,array['image/jpeg','image/png','image/webp']);
create policy "Announcement image upload" on storage.objects for insert to authenticated with check(bucket_id='announcement-images' and notification_private.is_admin() and name ~ '^[0-9a-f-]{36}[.](jpg|jpeg|png|webp)$');
create policy "Announcement image read" on storage.objects for select to authenticated using(bucket_id='announcement-images' and notification_private.can_read_image(name));
-- No overwrite/delete policy; replace by new immutable upload and change draft reference.
create function public.admin_notification_save(p_id uuid,p_data jsonb) returns uuid language plpgsql security definer set search_path='' as $$
declare m notification_private.messages%rowtype; id_out uuid; aud text:=coalesce(p_data->>'audience','all'); target uuid:=nullif(p_data->>'target_id','')::uuid; rec uuid[]; ch text[]; img text:=nullif(p_data->>'image_path',''); expiry timestamptz:=nullif(p_data->>'expires_at','')::timestamptz;
begin
 perform question_report_private.require_admin();
 if jsonb_typeof(p_data) is distinct from 'object' then raise exception 'Invalid announcement' using errcode='22023'; end if;
 select coalesce(array_agg(distinct x::uuid),'{}'::uuid[]) into rec from jsonb_array_elements_text(coalesce(p_data->'recipients','[]')) x;
 select coalesce(array_agg(distinct x),'{}'::text[]) into ch from jsonb_array_elements_text(coalesce(p_data->'channels','["inapp"]')) x;
 if aud='exam' and not exists(select 1 from public.exams where id=target) or aud='paper' and not exists(select 1 from public.papers where id=target) or aud='subject' and not exists(select 1 from public.subjects where id=target) or aud='individual' and exists(select 1 from unnest(rec) x where not exists(select 1 from public.profiles p join auth.users u on u.id=p.id where p.id=x and coalesce(u.raw_app_meta_data->>'role','student')='student' and not u.is_anonymous)) then raise exception 'Invalid audience' using errcode='22023'; end if;
 if img is not null and not exists(select 1 from storage.objects o where o.bucket_id='announcement-images' and o.name=img and o.archived_at is null and not coalesce(o.is_delete_marker,false) and o.metadata->>'mimetype' in ('image/jpeg','image/png','image/webp') and case when o.metadata->>'size' ~ '^[0-9]{1,9}$' then (o.metadata->>'size')::bigint between 1 and 2097152 else false end) then raise exception 'Announcement image missing or invalid' using errcode='22023';end if;
 if p_id is not null then select * into m from notification_private.messages where id=p_id for update; if not found or m.event_key is not null or m.state<>'draft' then raise exception 'Only manual drafts can be edited' using errcode='22023';end if; end if;
 insert into notification_private.messages(id,title,body,category,channels,priority,audience,target_id,recipients,image_path,image_alt,action_label,action_path,popup_frequency,pinned,expires_at,created_by)
 values(coalesce(p_id,gen_random_uuid()),btrim(coalesce(p_data->>'title','')),btrim(coalesce(p_data->>'body','')),coalesce(p_data->>'category','announcement'),ch,coalesce(p_data->>'priority','normal'),aud,target,rec,img,nullif(p_data->>'image_alt',''),nullif(p_data->>'action_label',''),nullif(p_data->>'action_path',''),coalesce(p_data->>'popup_frequency','once'),coalesce((p_data->>'pinned')::boolean,false),expiry,auth.uid())
 on conflict(id) do update set title=excluded.title,body=excluded.body,category=excluded.category,channels=excluded.channels,priority=excluded.priority,audience=excluded.audience,target_id=excluded.target_id,recipients=excluded.recipients,image_path=excluded.image_path,image_alt=excluded.image_alt,action_label=excluded.action_label,action_path=excluded.action_path,popup_frequency=excluded.popup_frequency,pinned=excluded.pinned,expires_at=excluded.expires_at,updated_at=now()
 returning id into id_out;
 insert into public.admin_audit_logs(admin_id,action,entity_type,entity_id,details) values(auth.uid(),'notification_draft_saved','notification',id_out,jsonb_build_object('audience',aud,'channels',ch));
 return id_out;
end $$;
create function public.admin_notification_action(p_id uuid,p_action text,p_publish_at timestamptz default null) returns jsonb language plpgsql security definer set search_path='' as $$
declare m notification_private.messages%rowtype; t timestamptz:=coalesce(p_publish_at,now());
begin
 perform question_report_private.require_admin();
 select * into m from notification_private.messages where id=p_id for update;
 if not found then raise exception 'Announcement not found' using errcode='P0002';end if;
 if p_action='publish' and m.state='draft' and (m.expires_at is null or m.expires_at>greatest(t,now())) then update notification_private.messages set state='published',publish_at=greatest(t,now()),updated_at=now() where id=p_id;
 elsif p_action='archive' and m.state<>'archived' then update notification_private.messages set state='archived',updated_at=now() where id=p_id;
 else raise exception 'Invalid announcement action' using errcode='22023';end if;
 insert into public.admin_audit_logs(admin_id,action,entity_type,entity_id,details) values(auth.uid(),'notification_'||p_action,'notification',p_id,jsonb_build_object('publish_at',t));
 return jsonb_build_object('id',p_id,'action',p_action);
end $$;
create function public.admin_notification_list(p_page integer default 1) returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb;
begin
 perform question_report_private.require_admin();
 select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc,x.id),'[]'::jsonb) into result from (
 select m.*,case when state='published' and publish_at>now() then 'scheduled' when state='published' and expires_at<=now() then 'expired' else state end display_status,
 (select jsonb_build_object('views',count(*) filter(where viewed_at is not null),'reads',count(*) filter(where read_at is not null),'dismissals',count(*) filter(where dismissed_at is not null),'acknowledged',count(*) filter(where acknowledged_at is not null),'clicks',count(*) filter(where clicked_at is not null)) from notification_private.receipts r where r.message_id=m.id) analytics
 from notification_private.messages m order by created_at desc,id limit 50 offset (least(greatest(coalesce(p_page,1),1),1000000)::bigint-1)*50) x;
 return result;
end $$;
create function public.student_notification_feed(p_channel text default 'inapp',p_unread boolean default false,p_page integer default 1) returns jsonb language plpgsql security definer set search_path='' as $$
declare s uuid:=question_report_private.require_student(); result jsonb;
begin
 if p_channel is null or p_channel not in ('inapp','dashboard') then raise exception 'Invalid channel' using errcode='22023';end if;
 with base as (select m.id,m.publish_at,m.pinned,m.priority,r.read_at,notification_private.payload(m,r) payload from notification_private.messages m left join notification_private.receipts r on r.message_id=m.id and r.student_id=s where p_channel=any(m.channels) and notification_private.visible(m,s)),
 page as (select * from base where not coalesce(p_unread,false) or read_at is null order by pinned desc,publish_at desc,id limit 50 offset (least(greatest(coalesce(p_page,1),1),1000000)::bigint-1)*50)
 select jsonb_build_object('unread',(select count(*) from base where read_at is null),'rows',coalesce((select jsonb_agg(payload order by pinned desc,publish_at desc,id) from page),'[]'::jsonb)) into result;
 return result;
end $$;
create function public.student_notification_event(p_id uuid,p_event text) returns boolean language plpgsql security definer set search_path='' as $$
declare s uuid:=question_report_private.require_student();
begin
 if p_event is null or p_event not in ('view','read','dismiss','acknowledge','click') then raise exception 'Invalid notification event' using errcode='22023'; end if;
 if not exists(select 1 from notification_private.messages m where m.id=p_id and notification_private.visible(m,s)) then return false;end if;
 insert into notification_private.receipts(message_id,student_id) values(p_id,s) on conflict do nothing;
 update notification_private.receipts set viewed_at=coalesce(viewed_at,now()),read_at=case when p_event in ('read','acknowledge','click') then coalesce(read_at,now()) else read_at end,dismissed_at=case when p_event='dismiss' then now() else dismissed_at end,acknowledged_at=case when p_event in ('acknowledge','click') then coalesce(acknowledged_at,now()) else acknowledged_at end,clicked_at=case when p_event='click' then coalesce(clicked_at,now()) else clicked_at end where message_id=p_id and student_id=s;
 return true;
end $$;
create function public.student_notification_mark_all_read() returns integer language plpgsql security definer set search_path='' as $$
declare s uuid:=question_report_private.require_student(); n integer;
begin
 insert into notification_private.receipts(message_id,student_id,read_at) select m.id,s,now() from notification_private.messages m where 'inapp'=any(m.channels) and notification_private.visible(m,s)
 on conflict(message_id,student_id) do update set read_at=excluded.read_at where notification_private.receipts.read_at is null;
 get diagnostics n=row_count;return n;
end $$;
create function public.student_notification_next_popup() returns jsonb language plpgsql security definer set search_path='' as $$
declare s uuid:=question_report_private.require_student(); m notification_private.messages%rowtype; r notification_private.receipts%rowtype;
begin
 perform pg_advisory_xact_lock(hashtextextended('notification-popup:'||s::text,0));
 if exists(select 1 from public.test_attempts a where a.student_id=s and a.status='in_progress' and a.timer_started_at is not null and (a.expires_at is null or a.expires_at>now())) then return null;end if;
 -- prevent stacked prompts across tabs/devices
 if exists(select 1 from notification_private.receipts z where z.student_id=s and z.popup_at>now()-interval '5 minutes') then return null;end if;
 select x.* into m from notification_private.messages x left join notification_private.receipts z on z.message_id=x.id and z.student_id=s
 where 'popup'=any(x.channels) and notification_private.visible(x,s) and z.acknowledged_at is null and (z.popup_at is null or (x.popup_frequency in ('daily','ack') and (z.popup_at at time zone 'Asia/Kolkata')::date<(now() at time zone 'Asia/Kolkata')::date))
 order by case x.priority when 'urgent' then 0 when 'important' then 1 else 2 end,x.pinned desc,x.publish_at desc,x.id limit 1;
 if not found then return null;end if;
 insert into notification_private.receipts(message_id,student_id,popup_at,viewed_at,popup_count) values(m.id,s,now(),now(),1) on conflict(message_id,student_id) do update set popup_at=now(),viewed_at=coalesce(notification_private.receipts.viewed_at,now()),popup_count=notification_private.receipts.popup_count+1 returning * into r;
 return notification_private.payload(m,r);
end $$;
create function public.student_notification_preferences(p_data jsonb default null) returns jsonb language plpgsql security definer set search_path='' as $$
declare s uuid:=question_report_private.require_student();r notification_private.preferences%rowtype;
begin
 insert into notification_private.preferences(student_id) values(s) on conflict do nothing;
 if p_data is not null then
 if jsonb_typeof(p_data) is distinct from 'object' then raise exception 'Invalid preferences' using errcode='22023';end if;
 update notification_private.preferences set push_enabled=coalesce((p_data->>'push_enabled')::boolean,push_enabled),exam_enabled=coalesce((p_data->>'exam_enabled')::boolean,exam_enabled),live_enabled=coalesce((p_data->>'live_enabled')::boolean,live_enabled),practice_enabled=coalesce((p_data->>'practice_enabled')::boolean,practice_enabled),content_enabled=coalesce((p_data->>'content_enabled')::boolean,content_enabled) where student_id=s;
 end if;
 select * into r from notification_private.preferences where student_id=s;
 return to_jsonb(r)-'student_id';
end $$;
create function public.student_push_subscription(p_endpoint text,p_p256dh text default null,p_auth text default null,p_enabled boolean default true) returns uuid language plpgsql security definer set search_path='' as $$
declare s uuid:=question_report_private.require_student(); d uuid;
begin
 if p_enabled is false then update notification_private.devices set active=false,updated_at=now() where student_id=s and endpoint=p_endpoint returning id into d;return d;end if;
 if p_endpoint is null or length(p_endpoint)>2048 or p_endpoint !~ '^https://(fcm[.]googleapis[.]com|updates[.]push[.]services[.]mozilla[.]com|([a-z0-9-]+[.])?push[.]apple[.]com|[a-z0-9-]+[.]notify[.]windows[.]com)/[A-Za-z0-9_./?=&%+~-]+$' or coalesce(p_p256dh,'') !~ '^[A-Za-z0-9_-]{87}$' or coalesce(p_auth,'') !~ '^[A-Za-z0-9_-]{22}$' then raise exception 'Invalid or unsupported push subscription' using errcode='22023';end if;
 perform pg_advisory_xact_lock(hashtextextended('notification-device:'||s::text,0));
 if (select count(*) from notification_private.devices where student_id=s and active)>=10 and not exists(select 1 from notification_private.devices where student_id=s and endpoint=p_endpoint and active) then raise exception 'Device limit reached' using errcode='54000';end if;
 -- Never transfer an existing endpoint to a different student without explicit unsubscribe.
 insert into notification_private.devices(student_id,endpoint,p256dh,auth_key) values(s,p_endpoint,p_p256dh,p_auth) on conflict(endpoint) do update set p256dh=excluded.p256dh,auth_key=excluded.auth_key,active=true,updated_at=now() where notification_private.devices.student_id=s returning id into d;
 if d is null then raise exception 'Device subscription already linked; unsubscribe first' using errcode='42501';end if;
 return d;
end $$;
revoke all on function public.admin_notification_save(uuid,jsonb),public.admin_notification_action(uuid,text,timestamptz),public.admin_notification_list(integer),public.student_notification_feed(text,boolean,integer),public.student_notification_event(uuid,text),public.student_notification_mark_all_read(),public.student_notification_next_popup(),public.student_notification_preferences(jsonb),public.student_push_subscription(text,text,text,boolean) from public,anon,authenticated;
grant execute on function public.admin_notification_save(uuid,jsonb),public.admin_notification_action(uuid,text,timestamptz),public.admin_notification_list(integer),public.student_notification_feed(text,boolean,integer),public.student_notification_event(uuid,text),public.student_notification_mark_all_read(),public.student_notification_next_popup(),public.student_notification_preferences(jsonb),public.student_push_subscription(text,text,text,boolean) to authenticated;

