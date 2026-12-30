# Student Management backend

Phase 1 backend; UI intentionally deferred.

## Database API
- `admin_student_directory`: search, exam/status/joined date filters and pagination (maximum 200 rows per page), summary counts. Excludes admin users.
- `admin_student_detail`: registered exam preferences, submitted performance aggregates, paged attempt records, notes and audit history.
- `admin_student_add_note`: private 1–2000 character notes and audit log.
- `admin_student_export`: same filters as directory; 200 rows/page. Future UI assembles the XLSX; sanitize spreadsheet cells against formula injection.
- Account begin/finish RPCs: service role only; reserve and audit requests, reject non-admin actor and non-student target, require suspension reason, prevent concurrent in-flight actions, throttle recovery requests.

## Account actions
Invoke Edge Function `admin-student-account` with the signed-in administrator's access token and JSON `{student_id, action, reason?}`. Actions: suspend (nonblank reason, max 500 chars), reactivate, reset_password. The service role key remains in the Edge runtime. The function verifies the user and checks a current Data API session and database role before invoking the Auth admin API. Auth bans preserve profile, test and response data. Requests are audited before and after the Auth operation. If the response indicates an audit failure, verify account status before retrying. A reset success means Auth accepted a request, not guaranteed delivery.

## Session enforcement
A PostgREST pre-request hook validates authenticated users against auth.users and auth.sessions; anon and service-role calls are unaffected. The question image bucket has a restrictive policy checking the same predicate. Previously issued signed URLs may remain usable until expiry. Realtime/other non-Data API services need separate review if enabled. The hook is a production-wide change; validate ordinary login and exam flows during integration. Emergency rollback: reset the authenticator role's pgrst.db_pre_request setting, notify pgrst to reload config, and drop only the new restrictive storage policy after authorized review.

## Recovery
The Edge function requests a Supabase Auth recovery email with a trusted redirect based on MOCK_BUDDY_APP_ORIGIN (defaults to https://ugc-net-mock-test.vercel.app). No password or recovery link is returned to administrators. The existing browser client uses PKCE; a backend route /auth/recovery supports one-time token-hash redemption to cookie-backed sessions. Before enabling reset in the admin UI, verify Auth Site URL, redirect allowlist, email provider/delivery and recovery template. Recommended template link: `{{ .SiteURL }}/auth/recovery?token_hash={{ .TokenHash }}&type=recovery`. Template changes are intentionally not applied automatically. Test both admin-initiated and self-service recovery with a controlled inbox before launch.

## Verification
Rollback-only dummy database tests passed for directory/search/pagination, detail, notes, audit, non-admin rejection, active and suspended session guard, simulated reactivation, service-only privileges, action concurrency, audit idempotency, reset cooldown, actor/target rejection, export and revoked-session rejection. Dummy fixtures rolled back. SQL tests simulated the Auth ban state; they did not issue an actual ban or send a recovery email. Live Edge invocation, recovery email, HTTP gateway, UI and whole-platform regression tests remain to be performed. 
