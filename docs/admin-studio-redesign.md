# Mock Buddy — Admin Studio responsive redesign

This UI-only revision applies the existing Signature Indigo identity to the full Admin Studio. It preserves all database schema, authorization checks, RPCs, backend operations, exam rules, and existing destructive-action confirmation gates. No data is deleted or modified as part of the redesign.

## Route coverage

| Route | Visual improvements |
|---|---|
| `/admin` | Live statistics with unavailable counts identified; available/planned modules separated; direct paths to academic structure, cycles, question bank and assessment tools. |
| `/admin/login` | Admin-specific sign-in presentation; unchanged credential handling and role checks. |
| `/admin/exams` | Shared responsive navigation and consistent form/card controls. Existing draft deletion, availability and stage workflows remain unchanged. |
| `/admin/exams/structure` | Shared visual system for paper/section/subject workspace and drawers. |
| `/admin/syllabus` | Responsive unit/topic workspace, controls and drawers; atomic Excel import unchanged. |
| `/admin/exams/cycles` | Shared responsive navigation, exam cycle/schedule views and upload preview. |
| `/admin/questions` | Excel upload and review tabs, readable filters and contained horizontally scrolling question table; all import and approval logic unchanged. |
| `/admin/tests` | Responsive test detail/selection panels, status and controls; save/publish behavior unchanged. |
| `/admin/full-length` | Consistent details, Excel import, validation and preview panels; fixed UGC NET workflow unchanged. |

Desktop retains an organised sidebar; tablets and phones use a single top navigation disclosure with large targets, active links, keyboard focus and Escape closing. The logo and exact tagline remain visible where appropriate. No new backend workflows or planned modules are activated.

## Verification checklist

- Run the Next.js production build using CI's placeholder Supabase environment; do not point tests at production data.
- Check admin login and unauthorized access on desktop and phone.
- With an authorized test account, inspect each route, navigation and active item, filters, drawer sizing, table scroll, validation messages, and safe cancellation paths. Use a staging/test dataset for write-path testing only.
- Verify that desktop/mobile views use the same controls, that unavailable dashboard counts are not displayed as zero, and that no new auth or data-writing operation was added.
- Verify GitHub CI and the primary deployment; real signed-in device testing remains a separate check.
