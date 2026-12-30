# Phase 5: Mentorship backend

Additive database-only implementation. Existing approved student UI and sample-only previews unchanged. No real mentors, reviews, bookings, meetings or payments seeded. No paid provider enabled.

## Admin APIs
- admin_mentor_save(id or null, data): name, headline, bio, qualifications/expertise/languages arrays, education array, experience_years, verified, buffer_minutes, photo_path, subject_ids, optional account_id (existing non-admin account). Full profile payload on edit. Link account only after verifying identity; consent is bound to account at booking. No admin role granted.
- admin_mentor_state(id,state): draft/published/inactive. Active service required to publish. Deactivation stops new bookings, not existing commitments.
- admin_mentor_service_save(id or null,mentor_id,data): title, description, duration_minutes 10–180, price_paise, active.
- admin_mentor_availability_save(id or null,mentor_id,data): either weekday (ISO 1–7) or on_date, start_local, end_local, blocked, active. Date-specific positive windows override weekly positive windows. Blocked windows take precedence. No overnight intervals. Edit or deactivate rules; already confirmed bookings are preserved.
- admin_mentor_list(page), admin_mentorship_summary(), admin_mentor_booking_list(status,page).
- admin_mentor_booking_action(id,action,value): meeting (allowlisted Google Meet or Zoom HTTPS link), cancel (required reason), completed/no_show after end. No fabricated payment state.
- admin_mentor_reschedule(id,new_start,reason): free confirmed upcoming bookings; rechecks availability and overlap; clears meeting link; audit history. 
- admin_mentor_review_list(page), admin_mentor_review_state(booking_id,published/hidden). Ratings come from moderated reviews of completed sessions only.

## Student APIs
- student_mentor_catalog(search,subject_id,page): published profiles and active session types; real aggregate rating and completion count. Private account ID excluded. Paid service booking_enabled=false.
- student_mentor_slots(service_id,start_date,days): 15-minute starts, IST, max 14-day query and 90-day booking horizon, minimum 15-minute lead. Duration + mentor buffer checked against availability and competing bookings. Slot list is indicative, final validation in booking transaction.
- student_mentor_book(service_id,start,request_id,notes,consent): free services only. Transaction advisory locks for student and mentor, final price/availability validation, idempotent request IDs, max five upcoming confirmed sessions. No double booking or overlapping student sessions through these APIs. All mutation paths must preserve lock discipline.
- student_mentor_bookings(page): own bookings only; fee/status/notes/photo path and join eligibility. UI hides amount from list cards per approved design.
- student_mentor_join(booking_id): owner only, confirmed and within 10 minutes before start through end, assigned link only. External meeting platform controls actual admission; link could be copied after disclosure.
- student_mentor_change(id,cancel/reschedule,new_start,reason): free confirmed bookings, default one-hour cutoff; preserve price/duration snapshot; clear old meeting URL on change. No student permanent deletion.
- student_mentor_consent(id,bool): explicit optional consent, default false, revocable. Grant requires matching linked mentor account; no consent accepted if unlinked at booking.
- student_mentor_review(id,rating,body): completed owned booking, one review per booking; moderation before publication. student_mentor_reviews(mentor_id,page) returns published anonymous reviews.
- mentor_assigned_sessions(page): verified account binding, own assigned booking only, session notes; no student contact information. mentor_session_analytics(id): explicit live consent, confirmed session within 24h before start through end, matches original and current mentor account. Last 90 days, up to 200 released attempts, aggregate accuracy/time/practice days and unit-level performance only. No raw responses or answer keys. Access audited.

## Photos, notification integration, financial safety
Private mentor-photos bucket, JPEG/PNG/WebP up to 2 MiB, admin immutable uploads; published profile or authorized participant can read. UI should use short-lived signed URLs and compress images; actual storage upload/read test pending.
Booking confirmation, reschedule, cancellation, completion/feedback, no-show and meeting-ready events create personal notifications through existing engine. Five-minute reminder cron sends 30-minute reminders and invalidates outdated reminders on reschedule/cancellation. In-app records created, actual Web Push still dependent on Phase 4 activation.
Paid amounts in integer INR paise; schema contains hold expiry, verified payment event ledger, earnings and refund status scaffolding. No paid hold/checkout API, payment webhook, refunds, commissions or payout automation enabled. Gateway, booking terms, fee/refund/commission policy must be finalized before paid booking. Never trust client payment confirmation. No fabricated receipts or financial data.

## Verification
Initial SQL test exposed ambiguous booking alias, fixed in tracked migration. Rollback-only fixture tests subsequently passed: mentor/profile/service/availability/publish, catalog, blocked slots, free booking, idempotency, paid gate, unauthorized admin/early join, overlap including buffer, ownership isolation, reschedule, notifications, mentor assignment, revoked consent denial, meeting assignment, completion, review uniqueness/moderation and scheduler. Second rollback fixture passed admin reschedule, reminder creation, consent-authorized empty academic aggregate, authorized join, cancellation and old reminder cleanup. No real records retained. Actual parallel-request stress testing, image storage, nonempty analytics accuracy, external meeting admission, browser/API/frontend integration, security review and whole-platform regression testing still required. Recurring schedule and one-hour policy are provisional defaults, adjustable by future policy migration.
