# F1 — Desktop command centre

Approved Design D, desktop first. Six compact overview cards on wide desktops, responsive wrapping on smaller screens, no welcome hero or repeated module grid. Existing BrandLogo and academic-indigo sidebar. Shared navigation categories can collapse, mobile menu remains accessible by keyboard. No change to student UI or database.

Overview uses live admin_business_analytics RPC (all time), separate current question review count, upcoming published live tests and recent import batches. Missing/failed values are shown as dashes or explicit unavailable states, never as fake zero values. Revenue is platform-wide gross verified collections, and active students are all-time recorded activity, not today's active users. Current backlog separate from date-range analytics. Refresh repeats queries and sign-out retains existing auth flow.

F2–F7 entries remain labelled Pending and non-interactive until real routes are implemented. Announcement and mentor quick actions disabled until their screens exist. Existing Upload, Exam, Question Bank, Test Builder, Full-Length and student-site navigation remains available. No new fake pages.

Verification still required on deployed authenticated browser: 1440x900 and 1280x720 desktop, 1024px tablet, 390px mobile, sidebar collapse, navigation, loading/error states, refresh, sign out and live values. Build/deployment tracked separately; no claim of runtime testing until verified. Existing backend hardening and migration reconciliation remain out of scope.
