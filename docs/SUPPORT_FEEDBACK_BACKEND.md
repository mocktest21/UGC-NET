# Phase 6 — Simple Support & Feedback backend

Two independent submission types. No chat, ticket assignment, escalation hierarchy, reopening workflow, chatbot, paid service or changes to Question Reporting. No UI changes.

## Student APIs
- student_support_ticket_create(request_id,category,subject,description,exam_id?,attachment_id?): categories technical/account/test/mentorship/payment/other. Returns UUID, unique MB-number and duplicate flag. Subject 1–150 characters, description 1–3000. Optional exam must be in student's preferences.
- student_support_tickets(page): own tickets only, includes status, resolution and attachment path. No internal notes.
- student_feedback_submit(request_id,category,rating,body?,exam_id?,attachment_id?): categories general/suggestion/content/usability/other, rating 1–5, optional body max 2000. Returns feedback UUID.
- student_support_prepare_attachment(kind,extension): reserves one immutable private path for ticket or feedback. Upload to returned bucket/path using current student JWT, upsert=false, correct MIME type. Submit attachment ID with the relevant form within 20 minutes. One screenshot per submission. JPEG/PNG/WebP, max 2 MiB. No public URLs; use authenticated download or short-lived signed URLs. Only owner and admin (after attachment to record) may read; owner verified at submission. Do not include passwords, OTPs or personal financial details in screenshots. UI should compress/validate image and render all submitted text as text, not HTML.

## Admin APIs
- admin_support_list(kind,search?,status?,category?,exam_id?,student_id?,rating?,from?,to?,page?,size?): kind ticket/feedback, pagination max 200, exact status/category/IDs/rating, text search. Date interval [from,to). Includes student name/email and attachment reference.
- admin_support_notes(kind,id,body?): list latest 100 private notes or add note and audit. Never visible to student.
- admin_support_ticket_status(id,status,resolution?): open/in_progress/resolved, mandatory resolution message on final resolution; repeat same resolution is idempotent. Resolved is terminal; student can submit a new ticket if issue persists. No chat. Resolution visible in My Tickets and delivered as a personal in-app notification via existing notification engine.
- admin_feedback_status(id,status,notify=false): new/reviewed/planned/implemented/archived. Optional notification on implemented, deduplicated.
- admin_support_summary(): ticket counts, feedback counts, average rating, 1–5 rating distribution.
- admin_support_export: same filters as list, 200 rows per page, sanitized formula-like strings, no screenshot paths, logs export. UI creates actual XLSX and must render cells as plain strings. No internal notes in export.

## Security / limits
Private support schema with four RLS-enabled tables, no authenticated direct reads; guarded RPCs use existing live session/admin/student authorization. Attachments use private bucket and restrictive isolation policies. Default per-student rolling 24-hour limits: five tickets, three feedback submissions, five upload reservations. Exact matching duplicate open tickets/feedback suppressed for 24 hours; request ID retries idempotent; lock prevents quota races. No destructive actions. Unattached uploads retained until future storage-API cleanup policy is implemented; no automatic file deletion. Existing Question Reporting remains separate. Push notifications depend on Phase 4 activation; no actual device sends.

## Verification
Rollback fixtures passed submission, unique ticket number, duplicate suppression, rating checks, upload reservation and missing-file rejection, cross-student ticket/attachment access denial, admin authorization, filtering, internal notes, three-state lifecycle, required resolution, rating summary, deduplicated personal notifications, private notes exclusion, attachment quota and cleanup. Separate rollback fixture passed filtered export, spreadsheet formula protection and screenshot path exclusion. No real student records or messages created in tests. Actual storage upload/download, MIME content validation, UI integration, concurrent load tests, full-platform security regression, and actual XLSX file generation remain pending. Security advisor warnings for guarded definer functions/private RLS tables remain to review; no claim of zero security issues.
