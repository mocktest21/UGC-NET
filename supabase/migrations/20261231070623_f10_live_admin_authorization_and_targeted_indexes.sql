create or replace function student_admin_private.live_admin_allowed()
returns boolean language sql stable security definer set search_path='' as $$
 select coalesce(auth.jwt()->'app_metadata'->>'role'='admin',false)
 and student_admin_private.session_allowed()
 and exists(select 1 from auth.users u where u.id=auth.uid() and u.raw_app_meta_data->>'role'='admin' and not coalesce(u.is_anonymous,false))
$$;
revoke all on function student_admin_private.live_admin_allowed() from public,anon,authenticated;
grant execute on function student_admin_private.live_admin_allowed() to anon,authenticated,service_role;
create or replace function public.is_mockmaster_admin()
returns boolean language sql stable security invoker set search_path='' as $$
 select student_admin_private.live_admin_allowed()
$$;
-- Targeted additive indexes for frequently joined/filterable foreign keys.
create index if not exists f10_audit_admin_idx on public.admin_audit_logs(admin_id);
create index if not exists f10_questions_unit_idx on public.questions(unit_id);
create index if not exists f10_questions_topic_idx on public.questions(topic_id);
create index if not exists f10_tests_exam_idx on public.tests(exam_id);
create index if not exists f10_tests_paper_exam_idx on public.tests(paper_id,exam_id);
create index if not exists f10_tests_subject_idx on public.tests(subject_id);
create index if not exists f10_tests_rule_idx on public.tests(exam_rule_version_id);
create index if not exists f10_tests_default_rule_idx on public.tests(mode_default_rule_id);
create index if not exists f10_attempt_time_question_idx on public.attempt_question_time_segments(test_question_id);
create index if not exists f10_feature_exam_idx on business_analytics_private.feature_days(exam_id);
create index if not exists f10_feature_paper_idx on business_analytics_private.feature_days(paper_id);
create index if not exists f10_feature_subject_idx on business_analytics_private.feature_days(subject_id);
create index if not exists f10_booking_mentor_idx on mentorship_private.bookings(mentor_id);
create index if not exists f10_booking_service_idx on mentorship_private.bookings(service_id);
create index if not exists f10_booking_exam_idx on mentorship_private.bookings(exam_id);
create index if not exists f10_report_case_question_idx on question_report_private.cases(question_id);
create index if not exists f10_support_ticket_exam_idx on support_private.tickets(exam_id);
create index if not exists f10_support_feedback_exam_idx on support_private.feedback(exam_id);;
