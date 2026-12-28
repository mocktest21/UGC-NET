# Exam creation and configuration — Phase 1

Approved product architecture: exam creation independent of question upload; multiple selected examinations per student with one primary exam and a separate active workspace; preserve existing student UI and records.

## Backend now available
- Existing exams/papers/subjects/units/topics IDs and links preserved.
- New exams default inactive; engine_ready defaults false. Active exams require engine_ready. Existing UGC_NET marked supported solely for legacy compatibility, without changing its active status.
- exam_configurations is admin-readable (RLS); direct client writes revoked. admin_save_exam_configuration(uuid,jsonb,jsonb) authenticates the administrator, creates/updates metadata and optional complete pattern transactionally, logs changes. No publish operation. Only trusted backend/administrator operations should manage engine readiness; not a student-facing feature.
- Fields: name, stable uppercase code, optional description, short name, authority, HTTPS official website; total question count, total marks, duration minutes, combined/per-paper timing, uniform/paper-specific marking, marks per correct and penalty when uniform. Uniform marks total validated. Pattern can be absent for a draft.
- UGC NET pattern seeded from current application: 150 questions, 300 marks, 180 minutes, +2/0. Existing supported pattern locked until versioning/consumer integration.
- Existing syllabus admin exam creation and Excel import create inactive exams; direct activation of unverified exams blocked.
- Rollback-only database tests: draft creation and pattern, inactive guard, code lock, invalid marks atomic rollback, existing pattern lock, student read/write denied and audit insert verified. No QA exam retained (verify counts separately).

## Proposed admin UI (not yet implemented)
Exam & Syllabus > Exam Configuration > exam list and Add New Exam.
Step 1 Basic Details: name, generated/editable unique code before first save, short name, conducting authority, official website, description. Save Draft.
Step 2 Exam Pattern: total questions, duration, timing mode, marking mode, uniform correct and incorrect marks or paper-specific setup later, total marks calculated for uniform. Review and save configuration. No questions uploaded here. Papers/subjects, syllabus and exam cycles remain separate steps/modules. Do not offer publish until engine support and publication validation are complete.

## Remaining
New design approval and frontend RPC integration; paper-level pattern config and sums, transactional syllabus upload, ancestor-aware visibility for child rows, structured cycles, publication status/authorization, import audit and migration to stable configuration consumers. Legacy generic syllabus CRUD remains, not a complete exam setup UI. New table does not yet drive tests; no multi-exam student onboarding, active exam engine, primary exam persistence or switching implemented here. No changes to historical grading, question bank, student screens or production exam selection. No browser QA.
