create schema business_analytics_private;
revoke all on schema business_analytics_private from public,anon,authenticated;
create table business_analytics_private.feature_days(
 student_id uuid not null references public.profiles(id) on delete cascade,
 activity_date date not null, feature text not null check(feature in ('smart_quiz','build_test','mock_test','pyq','live_test','mentorship')),
 exam_id uuid not null references public.exams(id) on delete cascade,
 scope_key text not null,paper_id uuid references public.papers(id) on delete cascade,subject_id uuid references public.subjects(id) on delete cascade,
 created_at timestamptz not null default now(),primary key(student_id,activity_date,feature,exam_id,scope_key)
);
alter table business_analytics_private.feature_days enable row level security;
revoke all on business_analytics_private.feature_days from public,anon,authenticated;
create index business_feature_date on business_analytics_private.feature_days(activity_date,exam_id,feature);
create function business_analytics_private.validate_scope(e uuid,p uuid,s uuid) returns void language plpgsql stable security definer set search_path='' as $$
begin
 if e is not null and not exists(select 1 from public.exams where id=e) then raise exception 'Invalid exam' using errcode='22023';end if;
 if p is not null and not exists(select 1 from public.papers x where x.id=p and (e is null or x.exam_id=e)) then raise exception 'Invalid paper' using errcode='22023';end if;
 if s is not null and not exists(select 1 from public.subjects x where x.id=s and (e is null or x.exam_id=e) and (p is null or x.paper_id=p)) then raise exception 'Invalid subject' using errcode='22023';end if;
end $$;
create function business_analytics_private.student_matches(student uuid,e uuid,p uuid,s uuid) returns boolean language sql stable security definer set search_path='' as $$
 select (e is null and p is null and s is null) or exists(select 1 from public.student_exam_preferences x where x.student_id=student and (e is null or x.exam_id=e) and (s is null or x.selected_subject_id=s) and (p is null or exists(select 1 from public.papers y where y.id=p and y.exam_id=x.exam_id and (y.is_compulsory or exists(select 1 from public.subjects z where z.id=x.selected_subject_id and z.paper_id=p)))))
$$;
create function public.student_record_feature_day(p_feature text,p_exam_id uuid,p_paper_id uuid default null,p_subject_id uuid default null) returns boolean language plpgsql security definer set search_path='' as $$
declare actor uuid:=question_report_private.require_student();d date:=(now() at time zone 'Asia/Kolkata')::date;k text;paper uuid:=p_paper_id;
begin
 if p_feature is null or p_feature not in ('smart_quiz','build_test','mock_test','pyq','live_test','mentorship') or p_exam_id is null then raise exception 'Invalid feature' using errcode='22023';end if;
 perform business_analytics_private.validate_scope(p_exam_id,p_paper_id,p_subject_id);
 if paper is null and p_subject_id is not null then select paper_id into paper from public.subjects where id=p_subject_id;end if;
 if not business_analytics_private.student_matches(actor,p_exam_id,paper,p_subject_id) then raise exception 'Scope not enrolled' using errcode='42501';end if;
 k:=coalesce(paper::text,'-')||':'||coalesce(p_subject_id::text,'-');
 perform pg_advisory_xact_lock(hashtextextended('analytics-feature:'||actor::text,0));
 if (select count(*) from business_analytics_private.feature_days f where f.student_id=actor and f.activity_date=d)>=60 then return false;end if;
 insert into business_analytics_private.feature_days(student_id,activity_date,feature,exam_id,scope_key,paper_id,subject_id) values(actor,d,p_feature,p_exam_id,k,paper,p_subject_id) on conflict do nothing;
 return found;
end $$;
create function business_analytics_private.revenue(lo timestamptz,hi timestamptz) returns jsonb language sql stable security definer set search_path='' as $$
 with events as (select e.booking_id,b.student_id,e.kind,e.amount_paise,e.verified_at from mentorship_private.payment_events e join mentorship_private.bookings b on b.id=e.booking_id where e.verified_at<hi and e.currency='INR'),
 balances as (select student_id,booking_id,sum(case when kind='payment' then amount_paise::bigint else -amount_paise::bigint end) balance from events group by student_id,booking_id),
 totals as (select coalesce(sum(amount_paise) filter(where kind='payment' and verified_at>=lo),0) gross,coalesce(sum(amount_paise) filter(where kind='refund' and verified_at>=lo),0) refunds from events)
 select jsonb_build_object('scope','platform_wide','currency','INR','gross_paise',gross,'refund_paise',refunds,'net_collections_paise',gross-refunds,'paid_students',(select count(distinct student_id) from balances where balance>0),'by_module',jsonb_build_array(jsonb_build_object('module','mentorship','gross_paise',gross,'refund_paise',refunds,'net_collections_paise',gross-refunds)),'source','verified_mentorship_payment_events','payment_gateway_enabled',false,'subscriptions_enabled',false,'paid_tests_enabled',false) from totals
$$;
revoke all on all functions in schema business_analytics_private from public,anon,authenticated;
revoke all on function public.student_record_feature_day(text,uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.student_record_feature_day(text,uuid,uuid,uuid) to authenticated;

