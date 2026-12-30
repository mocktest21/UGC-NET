create function public.admin_student_workspace(p_search text default '',p_exam_id uuid default null,p_subject_id uuid default null,p_status text default 'all',p_plan text default 'all',p_joined_after timestamptz default null,p_sort text default 'newest',p_page integer default 1,p_size integer default 50) returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb; lim int:=least(greatest(coalesce(p_size,50),1),200);
begin
perform question_report_private.require_admin();
if p_status is null or p_status not in ('all','active','suspended') or p_plan is null or p_plan not in ('all','free','paid') or p_sort is null or p_sort not in ('newest','oldest','name_asc','name_desc','email_asc','email_desc','recent_login','paid_first','status') then raise exception 'Invalid directory filter'; end if;
with paid as (select b.student_id from mentorship_private.payment_events e join mentorship_private.bookings b on b.id=e.booking_id where e.currency='INR' and e.verified_at<=now() group by b.student_id,b.id having sum(case when e.kind='payment' then e.amount_paise::bigint else -e.amount_paise::bigint end)>0),
base as (select p.id,p.full_name,u.email,p.created_at,u.last_sign_in_at,case when u.banned_until>now() then 'suspended' else 'active' end status,case when exists(select 1 from paid d where d.student_id=p.id) then 'paid' else 'free' end plan
from public.profiles p join auth.users u on u.id=p.id where coalesce(u.raw_app_meta_data->>'role','student')='student' and not coalesce(u.is_anonymous,false)
and (coalesce(p_search,'')='' or position(lower(left(p_search,200)) in lower(concat_ws(' ',p.full_name,u.email,p.id::text)))>0)
and ((p_exam_id is null and p_subject_id is null) or exists(select 1 from public.student_exam_preferences e where e.student_id=p.id and (p_exam_id is null or e.exam_id=p_exam_id) and (p_subject_id is null or e.selected_subject_id=p_subject_id)))
and (p_joined_after is null or p.created_at>=p_joined_after)),
filtered as (select * from base where (p_status='all' or status=p_status) and (p_plan='all' or plan=p_plan)),
ordered as (select f.*,row_number() over(order by case when p_sort='name_asc' then lower(full_name) end asc nulls last,case when p_sort='name_desc' then lower(full_name) end desc nulls last,case when p_sort='email_asc' then lower(email) end asc nulls last,case when p_sort='email_desc' then lower(email) end desc nulls last,case when p_sort='oldest' then created_at end asc,case when p_sort='recent_login' then last_sign_in_at end desc nulls last,case when p_sort='paid_first' then plan end desc,case when p_sort='status' then status end asc,created_at desc,id) ord from filtered f),
page as (select * from ordered order by ord limit lim offset (least(greatest(coalesce(p_page,1),1),1000000)::bigint-1)*lim)
select jsonb_build_object('total',(select count(*) from filtered),'rows',coalesce((select jsonb_agg((to_jsonb(x)-'ord')||jsonb_build_object('exams',coalesce((select jsonb_agg(jsonb_build_object('exam_id',e.exam_id,'exam_name',ex.name,'subject_id',e.selected_subject_id,'subject_name',s.name) order by ex.name,s.name) from public.student_exam_preferences e join public.exams ex on ex.id=e.exam_id left join public.subjects s on s.id=e.selected_subject_id where e.student_id=x.id),'[]'::jsonb)) order by x.ord) from page x),'[]'::jsonb),'summary',(select jsonb_build_object('total',count(*),'active',count(*) filter(where status='active'),'suspended',count(*) filter(where status='suspended'),'paid',count(*) filter(where plan='paid'),'new_this_week',count(*) filter(where created_at>=now()-interval '7 days')) from base)) into result;
return result;
end $$;
revoke all on function public.admin_student_workspace(text,uuid,uuid,text,text,timestamptz,text,integer,integer) from public,anon,authenticated;
grant execute on function public.admin_student_workspace(text,uuid,uuid,text,text,timestamptz,text,integer,integer) to authenticated;

create function public.admin_student_workspace_detail(p_student_id uuid,p_attempt_page integer default 1) returns jsonb language plpgsql security definer set search_path='' as $$
declare d jsonb; begin
perform question_report_private.require_admin();
d:=public.admin_student_detail(p_student_id,p_attempt_page);
return d||jsonb_build_object('phone_number',(select phone_number from public.profiles where id=p_student_id),'payment_events',coalesce((select jsonb_agg(to_jsonb(x) order by x.verified_at desc) from (select e.kind,e.amount_paise,e.currency,e.verified_at from mentorship_private.payment_events e join mentorship_private.bookings b on b.id=e.booking_id where b.student_id=p_student_id and e.verified_at<=now() order by e.verified_at desc limit 100) x),'[]'::jsonb),'plan',case when exists(select 1 from mentorship_private.payment_events e join mentorship_private.bookings b on b.id=e.booking_id where b.student_id=p_student_id and e.currency='INR' and e.verified_at<=now() group by b.id having sum(case when e.kind='payment' then e.amount_paise::bigint else -e.amount_paise::bigint end)>0) then 'paid' else 'free' end);
end $$;
revoke all on function public.admin_student_workspace_detail(uuid,integer) from public,anon,authenticated;
grant execute on function public.admin_student_workspace_detail(uuid,integer) to authenticated;;
