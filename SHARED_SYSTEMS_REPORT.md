# StudyStein Shared Systems Verification

## Overall status

Core server-side boundaries have been tightened and mocked regression coverage passes. Live database and paid-provider behavior remains unverified because no credentials are configured and outbound DNS is unavailable. The application is **not production-ready for durable workspace data**: projects, materials, and exports still rely on in-memory/local storage paths rather than end-to-end Supabase persistence.

## System status

| System | Final status | Evidence and remaining work |
|---|---|---|
| Authentication | **Code-verified; live Supabase blocked** | Bearer tokens are verified server-side through Supabase Auth. Production routes fail closed when Supabase Auth is not configured. Tokens are held in client memory, not local storage. Live login/session expiry was not exercised. |
| Roles and permissions | **Fixed and regression-tested** | Roles are resolved from the profile, not client input. Teacher-only lesson generation, assessments, assessment export, and email routes now use `requireTeacher`; user/provider-backed operations use `requireAnyUser`. Tests verify unauthenticated progress and student-to-teacher-operation denial. |
| Shared study context | **Partially verified** | `StudentWorkspace` keeps topic, subject, grade, mode, scope, source text, and generated results in mounted component state while tabs change. Modules receive the context as props. Context does not have a durable cross-session store; a reload or leaving/unmounting the workspace can lose unsaved state. Teacher and student context are independent. |
| Uploaded source and AI context | **Improved; content privacy incomplete** | Material ownership is checked before use, including requests without a project ID. AI receives generic source labels rather than filenames. Audio filenames are generic. Uploaded/pasted text is still sent to the provider and has no general name/PII scrubber. |
| File upload and parsing | **Code-level checks; production durability incomplete** | File extensions, size, signatures, and audio signatures are checked; parsed text is bounded. Private Supabase upload deletion is attempted before local material deletion. A remote upload failure during initial upload is still swallowed into a local/tmp fallback, which is not durable on Vercel. |
| Database operations | **Partially implemented; live verification blocked** | Supabase service-role writes and user-filtered reads exist for quiz sessions, quiz attempts, and Blurting. Errors in progress reads and evidence writes are surfaced. Quiz grade persistence is retry-recoverable. Projects/materials/exports are not fully written/read through Supabase. |
| Row Level Security | **Migration-reviewed; not live-tested** | Migration 001 defines owner policies; 002 removes the client quiz-session policy; 003 adds recoverable grade JSON; 004 replaces the recursive profile role check. No Supabase URL/keys were present; no migrations or RLS requests were run. |
| Student Progress Record | **Partial** | Quiz and Blurting evidence are persisted with authenticated user IDs and progress queries filter by that ID. Problem visualization has no attempt/evidence submission workflow and does not update SPR. No live row ownership checks were performed. |
| AI provider abstraction | **Code-reviewed and mock-tested; live blocked** | Provider names are allow-listed/de-duplicated; structured responses use JSON parsing and Zod; retries and provider fallback exist. Diagram response schema and edge references are now constrained. No real provider request succeeded in this environment. |
| Notifications/error handling | **Improved; partial** | Error responses do not fabricate provider success; provider failures are reported through route errors. Sentry sends generic error text and route/provider tags, not the raw exception. Some optional provider enrichment intentionally falls back to source results. |
| Export functionality | **Code-level and browser-tested; persistence incomplete** | Existing PDF/DOCX/PPTX paths remain. Download routes require an authenticated owner. Export records/files are not durable across Vercel invocations without a complete persistent repository/storage path. |
| Navigation/application state | **Browser-tested; unsaved state remains transient** | Desktop/mobile E2E passed on the prior state. Workspace tab changes retain context while mounted; navigation/reload persistence is not implemented. |
| API exposure and throttling | **Improved; distributed limits not implemented** | User and teacher middleware now protects sensitive/provider-backed routes. AI/tutor/voice use request limits. Rate-limit counters are process-local, so they are not a production-wide quota across serverless instances. |

## Findings fixed in this pass

### High — Sensitive routes were not consistently server-authorized

`server/app.ts` previously allowed unauthenticated access to progress and provider-backed functionality, and student callers could reach teacher quiz/email functionality. Added `requireAnyUser` and `requireTeacher` at route boundaries and applied the generation limiter to tutor and voice requests. Added regression coverage for progress denial and student-to-teacher operation denial.

### High — Material ownership could be bypassed with an omitted project ID

`POST /api/generate` now requires each selected material to belong to the authenticated user independently of whether a project ID was submitted. Material deletion and export download also require owner matches. A legacy ownerless export is denied rather than treated as public.

### Medium — Remote upload deletion and audio type validation

Owned material deletion now removes the private Storage object before deleting its local record; failures return a retryable error and preserve the record. Audio upload requests check bytes against the declared audio MIME type before transcription.

### Medium — Profile role policy recursion risk

Migration 004 uses a fixed-search-path `SECURITY DEFINER` role lookup instead of a self-referential `profiles` policy expression. The migration is additive to the role-policy change but has not been applied to any live database.

### Medium — Personal filename data sent to providers

Source files use generic labels in AI context; Groq Whisper receives a generic audio filename. Content-level PII remains a known gap.

## Database migration review

- `001_initial_schema.sql` creates the core tables, indexes, RLS policies, and private storage buckets. Its policy creation statements are not generally rerunnable; do not rerun against an initialized project.
- `002_student_quiz_sessions_server_only.sql` only drops the named quiz-session owner policy. It assumes migration 001 created the table; with RLS enabled and no other granting policy, browser clients cannot read answer keys.
- `003_recoverable_quiz_grades.sql` adds the stored grade result used to recover a successful grade after cleanup failure.
- `004_profiles_rls_role_guard.sql` replaces the self-referencing profile update policy with a role-preserving function/policy. Compatibility and effective privileges still need staging verification.

No destructive SQL was run or applied.

## Blocked live checks

The following environment variables were absent (only presence/absence was printed): `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, and all configured AI/voice/email/monitoring keys. Therefore live auth, migration compatibility, RLS enforcement, evidence persistence, progress retrieval, storage recovery, and AI-provider behavior were not verified.

A non-personal OpenAlex request was attempted because that public endpoint does not require credentials, but the environment could not resolve `api.openalex.org`; it is not marked live-verified.

## Required manual checks

1. Use a staging Supabase project with migrations 001–004 reviewed against its actual migration history; apply only missing additive migrations and do not rerun 001.
2. Test profile role preservation with authenticated requests, including a direct attempt to update the role; test two-user project, material, quiz, Blurting, and progress isolation using both server routes and anon-client RLS.
3. Test evidence persistence and retry paths for generated quiz, quiz grade, Blurting, and progress retrieval; confirm a failed insert or cleanup is surfaced and recoverable.
4. Test Storage upload/download/delete and failure recovery; the current initial-upload fallback requires replacement with a durable failure path before claiming Vercel persistence.
5. Implement durable Supabase project/material/export repositories, then verify restart/serverless-instance continuity and signed-file URLs.
6. Decide and implement whether problem-solving attempts should count as SPR evidence; currently there is no evidence-save workflow.
7. Test shared-context behavior across module switches, reloads, and user changes. In-memory workspace state is not persisted across reloads.

## Verification record

The latest fully current test run is documented in the task handoff. Typecheck and server unit tests were rerun after the route authorization changes; browser tests, build, and dependency audit were previously run before those newest route changes and must be rerun before release. Bundle inspection still shows a Three.js-containing chunk of 632.53 kB minified (162.25 kB gzip), so the build emits Vite’s >500 kB advisory.
