# StudyStein Complete Technical Audit

Audit date: 2026-12-19
Scope: complete repository implementation and configured workflows
Audit mode: read-only; no application source files were modified

> This report records the initial audit snapshot. Follow-up Student Workspace repair work is summarized in the final section; unresolved findings remain open unless explicitly marked repaired.

## Executive Assessment

StudyStein is a well-presented prototype with real document exporters, extraction, and a substantial React UI. It is **not production-ready**.

The repository has a critical persistence gap: `server/db.ts` does not implement SQLite or connect to Supabase despite the migrations and architecture documentation. Projects, materials, exports, and quiz progress exist only in process memory. Supabase is used for authentication, profiles, and object-storage helpers, but business rows are never read from or written to PostgreSQL. In serverless deployment, every instance starts with empty state and restarts lose it.

Two additional critical integrity issues are present: student quiz grading trusts answer indexes supplied by the browser, allowing fabricated scores, and the student material query does not enforce material ownership. There are also important policy violations: fixed demo physics/anatomy/animation content remains in the UI and the requested Student Progress Record/problem visualisation workflows are absent.

Overall state:

- Core UI rendering: partially complete
- Server API and validation: partial
- Export pipelines: substantial and locally functional
- Authentication: implemented but persistence-integrated inconsistently
- Database production readiness: not ready
- AI providers: adapters implemented, live integrations not verified
- Test coverage: meaningful unit/export coverage, but important workflows are mocked or missing
- Production deployment: not ready

## 1. Architecture Overview

### Runtime topology

- Frontend: React 19 + Vite, located in `client/src/`.
- Backend: Express 4 + TypeScript, located in `server/`.
- Local entry: `server/index.ts` listens on `PORT` or 3000.
- Vercel entry: `api/index.ts` exports the Express app as a serverless function.
- Shared schemas: `server/types.ts`.
- Database implementation: `server/db.ts`, currently an in-memory `Map`/array implementation despite migration-era APIs.
- Supabase integration: `server/supabase.ts`, Auth + profile + Storage helpers.
- PostgreSQL schema: `supabase/migrations/001_initial_schema.sql`.
- File extraction: `server/extract.ts`.
- AI provider chain: `server/ai.ts` and `server/providers.ts`.
- Export engines: `server/exports.ts`.
- Monitoring: `server/sentry.ts`.

### Scripts

| Script | Purpose | Audit result |
|---|---|---|
| `dev` | Build then run compiled server | No concurrent Vite dev server; the unified build works for local serving |
| `dev:api` | TypeScript server watch | Defaults to port 3000 unless `PORT` is set |
| `dev:web` | Vite on port 3000 | Proxy points `/api` back to port 3000, colliding with Vite and not the API process |
| `build` | Server compile + Vite build | Passed |
| `build:vercel` | Vite-only build | Available |
| `test` | Vitest server tests | Passed 32/32 |
| `test:e2e` | Playwright desktop/mobile | 4/8 passed after Chromium installation; 4/8 failed |
| `test:download` | Production download smoke | Exists, but not rerun during this audit |
| `typecheck` | Server and client type checks | Passed |

### Bundle and dependencies

- `three` and `@napi-rs/canvas` are used.
- Export dependencies include `pdfkit`, `pptxgenjs`, `jszip`, `sharp`, and `ffmpeg-static`.
- Vite build reports a ~958 KB JavaScript chunk.
- No unused-package scan was run, but `@testing-library` packages are installed while no component unit test suite was found.
- The repository contains deprecated documentation paths and stale status claims.

### Environment variables

Actual server usage exists for:

- AI: `AI_PROVIDER_ORDER`, Gemini, Groq, OpenRouter, Mistral, NVIDIA, Hugging Face, Cohere variables.
- Discovery: YouTube and OpenAlex.
- Voice: Deepgram, Groq STT, ElevenLabs.
- Email: Resend.
- Monitoring: Sentry.
- Supabase: URL, anon key, service-role key.
- Auth: `TEACHER_SIGNUP_CODE`.
- Deployment/runtime: `NODE_ENV`, `VERCEL`, `PORT`, `APP_ORIGIN`.
- Storage: `MAX_UPLOAD_MB`, `DATABASE_PATH`, `UPLOAD_DIR`, `EXPORT_DIR`, `OCR_LANG`.

The `.env.example` has every listed variable. Gemini now defaults to `gemini-2.5-flash`, but account/model availability still requires live-provider verification.

## 2. Complete Feature Inventory and Status

| Feature | Entry point | Backend | Status |
|---|---|---|---|
| Teacher Lesson Composer | `App.tsx`, `TeacherWorkspace.tsx` | `/api/generate` | Partially works; persistence is memory-only |
| Standard PPTX | Lesson outputs | `makePptx(..., false)` | Implemented and export-tested |
| Animated PPTX | Lesson outputs | `makePptx(..., true)` | Implemented and XML-markup-tested |
| PDF export | Lesson/student/teacher exports | `makePdf`, notes/assessment PDFs | Implemented and export-tested |
| DOCX export | Lesson/student/teacher exports | Custom DOCX ZIP builders | Implemented and export-tested |
| MP4 export | Lesson outputs | `makeMp4` + FFmpeg | Local Node only; disabled on Vercel; not provider-generated visuals |
| Interactive HTML ZIP | Lesson outputs | `makeInteractiveZip` | Implemented and tested |
| Smart Notes | Student notes tab | `/api/student/notes` | AI route implemented; no persistence |
| Series Notes | Generated inside Smart Notes | `/api/student/notes` | AI output and UI rendering implemented |
| Interactive Mind Map | Mind Map tab | Smart Notes response | AI data plus local SVG/PNG/HTML export |
| Educational Animation Studio | `AnimationStudio.tsx` | `/api/animation/plan` | AI plan plus fixed demo fallback; WebM recording UI exists |
| 3D Anatomy | `AnatomyStudio.tsx` | None | Fixed heart/brain/cell/lungs models; no AI generation |
| Physics Simulation | `PhysicsStudio.tsx` | None | Fixed four numerical simulations; no AI generation |
| Videos | Student/teacher discovery | `/api/youtube` | Real YouTube API integration |
| Research | Student discovery | `/api/openalex` | Real OpenAlex integration |
| AI Voice Studio | Teacher Voice tab | `/api/voice/*` | ElevenLabs/browser modes implemented |
| AI Call/Doubt Session | Voice tab | `/api/tutor`, `/api/voice/transcribe` | Implemented with text fallback and provider fallbacks |
| Blurting Recall | Student tab | `/api/student/blurting` | AI evaluation implemented; no session persistence |
| Student Knowledge Quiz | Student tab | `/api/student/quiz`, `/api/student/quiz/grade` | Generation works in principle; grading integrity is unsafe |
| Teacher Quiz Creator | Teacher quiz tab | `/api/teacher/quiz` | Implemented; PDF/DOCX export |
| Diagram Creator | Teacher diagrams tab | `/api/diagrams/generate` | AI JSON plus generic SVG renderer |
| Projects | `My Projects` | `/api/projects` | UI and API exist; data is process-memory-only |
| Exports history | `Exports` | `/api/exports` | UI/API exist; data and files are ephemeral |
| Student Progress Record | Not present | None | Missing |
| Problem Visualisation Panel | Not present | None | Missing |
| Admin workspace | `AdminWorkspace.tsx` | None | Intentionally placeholder |

## 3. Critical Findings

### C-1. Business persistence is in-memory in local and Vercel runtimes

- **Affected:** `server/db.ts`, `server/app.ts`, `server/exports.ts`
- **Evidence:** `db.ts` has `projectsStore`, `materialsStore`, `exportsStore`, and `quizAttemptsStore` Maps/arrays. It advertises these as SQLite-compatible but contains no SQLite library, SQL database initialization, or Supabase row writes.
- **Impact:** Projects, materials, exports, quiz attempts, and blurting state disappear on restart or serverless cold start. Supabase configuration does not make business data durable. Concurrent instances do not share state. Downloads and projects can disappear even though Supabase Storage is connected.
- **Fix:** Implement a real repository layer for Supabase and local SQLite/Postgres. Persist projects, materials, exports, quiz attempts, blurting, and SPR records. Remove or clearly isolate the memory implementation behind a non-production-only local adapter.

### C-2. Student quiz grading is client-authoritative

- **Affected:** `server/app.ts` `/api/student/quiz/grade`; `server/app.ts` quiz route; `StudentWorkspace.tsx` `submitStudentQuiz`
- **Evidence:** The request includes full questions with `answerIndex`, and the server uses the submitted `answerIndex` to determine correctness. It computes weak concepts and score from the same submitted payload. The UI has no server-issued quiz session identifier or signed answers.
- **Impact:** Any authenticated or unauthenticated caller can submit `chosenIndex === answerIndex` and fabricate a perfect score or arbitrary weak-concept history. Adaptive difficulty and SPR evidence are invalid.
- **Fix:** Generate a server-side quiz record/ID, store question answers and correct indexes privately, grade by quiz ID, require every answer if required, and persist the attempt by user. Never accept answer keys from the browser.

### C-3. Supabase schema and RLS are disconnected from application data

- **Affected:** `server/supabase.ts`, `server/app.ts`, `supabase/migrations/001_initial_schema.sql`
- **Evidence:** The migration defines projects, materials, exports, quiz, blurting, and RLS policies, but application routes call local `db` helpers rather than Supabase `.from(...)`. Only profiles and Storage helper operations use Supabase.
- **Impact:** RLS is not protecting real application data because the real app never stores that data in Supabase. Auth can appear connected while user data is lost and cross-instance visibility is impossible.
- **Fix:** Rework all CRUD routes to use Supabase in production and a real local database in development. Add integration tests for RLS and cross-user access.

## 4. High Findings

### H-1. Student material IDs are not owner-validated

- **Affected:** `/api/student/notes`, `/api/student/blurting`, `server/app.ts`
- **Evidence:** Student notes loads materials with `WHERE id IN (...)` and does not verify `owner_id`, project ownership, or the authenticated user. Blurting also accepts arbitrary `referenceText` from the client. The quiz generation route similarly accepts arbitrary `sourceText`.
- **Impact:** An authenticated student who knows or obtains another user's material UUID can place extracted text into AI prompts. Notes generation can expose private extracted chapter content to the current student and add it to provider requests.
- **Fix:** Resolve material IDs with an owner/project predicate, reject mismatches, and never accept material text generated or returned by an untrusted client.

### H-2. Loading a project can switch a student into the teacher UI

- **Affected:** `App.tsx` `loadProject`
- **Evidence:** `loadProject()` unconditionally executes `setWorkspaceRole('teacher')` after loading a project.
- **Impact:** A student can navigate to a project through the shared project list and see the Teacher workspace view, even though server routes should reject teacher operations. It creates confusing role/permission behavior and undermines the role separation.
- **Fix:** Keep `workspaceRole` from the authenticated role, set the project workspace mode based on `project.workspace_type`, and prevent cross-workspace role changes by UI and server checks.

### H-3. Fixed/premade content remains in core modules

- **Affected:** `AnimationStudio.tsx` `DEMO_PLANS`, `PhysicsStudio.tsx`, `AnatomyStudio.tsx` `MODEL_SPECS`, `DiagramStudio.tsx` `DIAGRAM_TYPES`
- **Evidence:** The UI contains fixed Physics, Chemistry, and Math animation plans, four fixed physics simulations, four fixed anatomy models, and fixed diagram-type choices. The animation UI has an explicit “Load Schematic Demo” button.
- **Impact:** Violates the project's stated AI-only content rule and presents misleading fixed educational material instead of topic-specific AI output.
- **Fix:** Remove demo plans/models/load buttons and make all learning assets AI-generated JSON validated by Zod and rendered through allow-listed generic components.

### H-4. Student Progress Record is absent

- **Affected:** No `SPR` component or route; `quizAttemptsStore`, blurting routes
- **Evidence:** Only in-memory quiz attempt records and transient UI state exist. No project/table/UI for an SPR, mastery evidence, recommendations, or longitudinal progress.
- **Impact:** A core requested feature is completely missing, and quiz/blurting outcomes cannot survive reload or server restart.
- **Fix:** Define the SPR data model and evidence events, then implement server persistence, RLS, retrieval, aggregation, and a student-facing history view.

### H-5. Problem Visualisation Panel is absent

- **Affected:** No listed component or route
- **Evidence:** No problem-analysis or problem-visualisation workflow exists outside generic lesson/diagram generation.
- **Impact:** A required module is not delivered.
- **Fix:** Add an AI-produced, Zod-validated problem visualisation schema and generic renderer, not a hardcoded subject solver.

### H-6. Local development scripts have a port/proxy conflict

- **Affected:** `package.json`, `vite.config.ts`, `server/index.ts`
- **Evidence:** `dev:web` and `dev:api` both default toward port 3000. Vite's `/api` proxy also targets 127.0.0.1:3000. This creates a Vite/API port collision and proxy loop depending on startup order.
- **Impact:** The documented split-development workflow is not reliable.
- **Fix:** Use an explicit API port (for example 3001), set `PORT=3001` in `dev:api`, and proxy `/api` to `http://127.0.0.1:3001`.

### H-7. Live AI provider configuration is unverified and defaults include a suspicious Gemini model

- **Affected:** `.env.example`, `server/ai.ts`
- **Evidence:** No provider credentials were available in the shell. The Gemini default was reviewed and changed to `gemini-2.5-flash`; live account/model availability remains untested.
- **Impact:** A deployment may report no usable provider or fail every Gemini call before fallback.
- **Fix:** Replace with a verified available model, require explicit model configuration, add live provider smoke tests, and document provider-specific model availability.

### H-8. OpenRouter free-tier enforcement is missing

- **Affected:** `server/ai.ts`, `.env.example`
- **Evidence:** The default model ends in `:free`, but `OPENROUTER_MODEL` is accepted with no validation that it ends in `:free`.
- **Impact:** Operators or deployments can unintentionally use paid models or violate the free-API rule.
- **Fix:** Reject any OpenRouter model name not ending in `:free`, and allow only free-tier model configuration.

### H-9. Open AI fallback and validation do not implement the required retry-with-validation-feedback pattern

- **Affected:** `server/ai.ts` `runStructuredPrompt`, `withRetry`
- **Evidence:** HTTP retries retry network/rate-limit/upstream calls, but Zod validation failures are immediately sent to provider fallback. No retry is made against the same provider with validation errors fed back.
- **Impact:** A valid provider response that misses the schema is discarded instead of repaired, while the next provider may be tried unnecessarily.
- **Fix:** Retry once per provider with a concise validation-error prompt, then fall back to the next provider.

## 5. Medium Findings

### M-1. Quiz attempts and adaptive quiz history are ephemeral

- **Affected:** `server/db.ts` `quizAttemptsStore`, `/api/student/quiz`, `/api/student/quiz/grade`
- **Evidence:** Recent accuracy is read from an in-memory array and not the Supabase `quiz_attempts` table.
- **Impact:** Adaptive difficulty resets on restart and cannot follow a student across devices.
- **Fix:** Persist attempts in Supabase and calculate difficulty from the server's recent user history.

### M-2. Partial quiz submission is allowed

- **Affected:** `/api/student/quiz/grade`, `StudentWorkspace.tsx`
- **Evidence:** The server does not require each question ID to have an answer. Missing answers count wrong and contribute weak concepts.
- **Impact:** Accidental partial submissions can be recorded as low mastery.
- **Fix:** Reject submissions missing required answers or require an explicit unanswered state with UI confirmation.

### M-3. No audio MIME/signature validation

- **Affected:** `/api/voice/transcribe`, `audioUpload`
- **Evidence:** Multer memory storage accepts any file and passes it to provider APIs; it does not inspect MIME/signature or filename.
- **Impact:** Oversized decode attempts or malformed audio can cause provider misuse and resource pressure.
- **Fix:** Add an audio allowlist, magic-byte validation, duration limits where possible, and provider-specific format checks.

### M-4. Supabase signup can create a partial account

- **Affected:** `/api/auth/signup`
- **Evidence:** Supabase Auth creates the user before profile upsert. Profile upsert or role verification failures return 502 after account creation.
- **Impact:** Users can exist in Auth without a usable profile and receive an ambiguous “contact owner” outcome.
- **Fix:** Return a reliable recovery state or transaction-like compensation, and ensure sign-in cannot proceed to an orphaned profile.

### M-5. Supabase Storage RLS is not explicitly configured

- **Affected:** migration `001_initial_schema.sql`, `supabase.ts`
- **Evidence:** Private buckets are inserted, but no `storage.objects` policies are declared. Direct storage access relies on admin-created signed URLs.
- **Impact:** Future direct client uploads or object reads could bypass expected ownership controls.
- **Fix:** Add explicit bucket/object RLS policies and use authenticated storage requests where appropriate.

### M-6. Email sharing lacks abuse-specific controls

- **Affected:** `/api/share/email`, `server/providers.ts`
- **Evidence:** Route is teacher-only and globally rate-limited, but has no dedicated email-per-minute limit or per-recipient/recipient-domain policy.
- **Impact:** A compromised teacher account can use the server as an outbound email relay within global limits.
- **Fix:** Add dedicated rate limits, validated allowed sender behavior, recipient limits, and audit logs containing no sensitive content.

### M-7. Tutor and AI routes may be expensive under burst traffic

- **Affected:** `server/app.ts`
- **Evidence:** `/api/tutor` has no `generateLimiter`; the global `/api` limiter allows 120 requests/minute, and Vercel has 60-second function duration.
- **Impact:** Cost/rate-limit exhaustion and timeout failures, especially with large source context or reranking.
- **Fix:** Apply generation limits per user/provider, queue/serialize provider calls, and shorten or chunk source context.

### M-8. Vercel cold state, temp files, and cache behavior are unreliable

- **Affected:** `server/db.ts`, `server/app.ts`, `server/exports.ts`
- **Evidence:** Cache and stores are process memory. `/tmp` paths are ephemeral. Discovery cache resets on cold start.
- **Impact:** Cache, ownership, project, material, export, and upload state may disappear.
- **Fix:** Move durable state to Supabase and use external caching or a small provider-adapter cache with documented limits.

### M-9. Main bundle is large

- **Affected:** Vite build
- **Evidence:** Production JS bundle is about 958 KB and exceeds Vite's 500 KB warning threshold.
- **Impact:** Slower mobile startup and more network transfer.
- **Fix:** Lazy-load studios and Three.js components and split vendor chunks.

### M-10. AI diagram output lacks a strict Zod schema

- **Affected:** `generateDiagramVisual`
- **Evidence:** The result is parsed by manual checks and string coercion rather than `zod`.
- **Impact:** Provider payload shape is less protected than lessons, notes, and quizzes.
- **Fix:** Define `DiagramVisualSchema`, validate nodes/connections/IDs, and reject invalid graph references.

### M-11. Documentation conflicts with implementation

- **Affected:** `ARCHITECTURE.md`, `SECURITY.md`, `VERCEL_DEPLOYMENT.md`, `TEST_REPORT.md`
- **Evidence:** Architecture describes local SQLite and loopback-only auth; implementation uses in-memory maps and optional Supabase. Vercel docs say Supabase persistence is prepared, not implemented by application business routes. Test report claims 8 e2e tests blocked by browser binary, but the rerun found 4 additional suite failures after Chromium installation.
- **Impact:** Operators will make incorrect deployment and capacity assumptions.
- **Fix:** Reconcile architecture/security/deployment docs with actual runtime and update test reports after every validation run.

### M-12. E2E suite is stale and incomplete

- **Affected:** `e2e/studio.spec.ts`
- **Evidence:** After browser installation:
  - 4 desktop/mobile tests passed.
  - The Physics test searches for an obsolete heading rather than the actual “Nonlinear Simple Pendulum (RK4 Integration)” heading.
  - The Admin test searches for an Admin role that is intentionally unavailable in local unauthenticated mode.
- **Impact:** The browser suite gives misleading coverage and cannot prove feature behavior.
- **Fix:** Use role-aware setup/auth fixtures and assert real component names; add actual generation, upload, export, grading, auth, and mobile interaction tests.

## 6. Low Findings

### L-1. Browser SpeechRecognition has language limitations

- **Affected:** `VoiceStudio.tsx`
- **Evidence:** Recognition is hardcoded to `en-US`.
- **Impact:** Indian/regional language users may fail voice doubts even where browser recognition exists.
- **Fix:** Derive recognition language from grade/context or expose a language setting.

### L-2. Service worker cache policy may need offline verification

- **Affected:** `public/sw.js`
- **Evidence:** The service worker was found but offline behavior was not exercised.
- **Impact:** PWA claims may not hold on mobile networks or after deployment updates.
- **Fix:** Test install, offline shell, update, and API-failure behavior.

### L-3. Accessibility is incomplete

- **Affected:** Several components
- **Evidence:** Interactive canvas/SVG visuals lack keyboard alternatives; drag-only mind-map pan; icon-only controls may lack consistent labels; modal focus trapping and Escape handling are not implemented.
- **Impact:** Students using keyboards or assistive technology cannot reliably complete workflows.
- **Fix:** Add focus management, keyboard equivalents for canvas/SVG actions, dialog labels, and automated accessibility checks.

### L-4. Mobile layouts need real interaction coverage

- **Affected:** E2E suite and responsive CSS
- **Evidence:** Mobile project currently runs the same shallow navigation tests, not upload/export/voice/anatomy flows.
- **Impact:** Responsive regressions can go unnoticed.
- **Fix:** Add mobile upload, tab switching, export, dialog, and canvas/WebGL checks.

## 7. Broken or Incomplete Functions

- `loadProject` switches a student to teacher mode.
- `App` does not load `curriculum` in `loadProject`, although it is in project data.
- Student projects do not provide a student project-detail workflow; they are loaded through the teacher-oriented preview.
- Student quiz result accuracy is not evidence-grade.
- Blurting sessions are not persisted.
- SPR is absent.
- Problem visualisation is absent.
- Admin functionality is intentionally absent.
- Fixed demo animation must be removed.
- Fixed anatomy and physics modules are not AI-generated.
- The dev split-server scripts do not have a coherent port setup.
- No live AI/provider integration check ran.
- No live Supabase/Auth/Storage integration check ran.

## 8. Security Assessment

### Authentication and authorization

- Supabase access tokens are verified server-side with `auth.getUser`.
- Roles are obtained from the profile table in the database, not from the client.
- Teacher signup requires a server-side code.
- `/api/generate`, `/api/teacher`, `/api/share`, and project lesson exports require teacher/admin roles.
- In local auth-disabled mode, `requireRole` allows unauthenticated access. This is acceptable only for explicitly local development, and production blocks auth-disabled protected routes.

### Remaining vulnerabilities

1. Material ownership is not checked on student notes. **High**
2. Quiz answer keys are accepted from the client. **Critical**
3. Supabase business data is not in PostgreSQL, so RLS does not protect real state. **Critical**
4. Email sharing has no dedicated abuse controls. **Medium**
5. Audio upload lacks signature validation. **Medium**
6. Multer file-size error is converted to generic HTTP 400 in the Express middleware, rather than consistently returning 413. **Low/Medium**
7. Upload and export paths are generally resolved under configured directories. **Positive control**
8. Exported HTML/JSON and SVG paths escape model text before insertion. **Positive control**
9. API keys remain server-side and `/api/status` exposes only booleans. **Positive control**

## 9. AI Integration Assessment

Configured providers:

- Gemini via `@google/genai`
- Groq OpenAI-compatible API
- OpenRouter OpenAI-compatible API
- Mistral OpenAI-compatible API
- NVIDIA OpenAI-compatible API
- Hugging Face OpenAI-compatible Router API
- Cohere Chat and Rerank
- YouTube Data API
- OpenAlex
- Deepgram STT
- Groq Whisper STT
- ElevenLabs TTS
- Resend

### Problems

- Live credentials were absent, so no live provider call or response was verified.
- Gemini's configured default model is unverified.
- OpenRouter does not enforce `:free`.
- Zod validation exists for major AI schemas, but diagram output is only manually checked.
- Fallback does not feed validation errors back to the provider as a repair attempt.
- AI answer fallback does not record which providers failed or preserve provider-specific detail.
- No AI result cache exists for lessons/notes/quiz beyond discovery caches.
- UI has no unified retry button in all AI failures; standing instruction requires retry once and clear retry state.
- Fixed demo content remains despite AI-failure policy.

## 10. Database Assessment

### Migration strengths

- Tables and foreign keys are defined.
- Basic owner and user indexes exist.
- RLS enables strict owner/user isolation.
- Private buckets are declared.
- Cascade delete is defined for projects and profiles.

### Migration gaps/problems

- `blurting_sessions` has RLS but no index on `user_id, created_at`.
- No table or migration for Student Progress Record evidence.
- No table for persisted adaptive quiz generation sessions.
- No storage object policies.
- No app query uses the migration tables.
- No migration for server-authoritative quiz sessions.
- No ownership constraints ensuring material/project consistency beyond application logic.

## 11. Performance and Scalability

- 958 KB main Vite bundle can delay mobile startup.
- FFmpeg and OCR are CPU-heavy and unsuitable for serverless concurrency.
- PDF extraction OCR is capped at 12 pages, but Tesseract worker initialization is process-level.
- MP4 generation uses hundreds of PNG frames and two FFmpeg passes.
- AI requests can run up to 55 seconds, and Vercel is capped at 60 seconds.
- No persistent cache for AI and no provider queues.
- Global per-IP rate limits are less effective behind shared networks or proxies.
- In-memory Maps and arrays do not scale horizontally.

## 12. UX and Accessibility

### Confirmed

- Teacher, student, and settings navigation renders.
- Student role selector works.
- Empty states exist for projects, exports, notes, mind map, and discovery.
- Loading states exist for major generation and export actions.
- Desktop and mobile Playwright snapshots rendered the shell.

### Problems

- Admin test cannot run in local unauthenticated mode because the admin role is intentionally not available.
- Physics E2E is stale and asserts a removed/incorrect heading.
- No robust keyboard controls for the physics/anatomy/mind-map canvases.
- Mind-map pan is pointer-oriented.
- Dialogs do not implement focus trapping or guaranteed Escape handling.
- Student project load switches workspace role.
- No browser test covers real generation, file upload, download, auth, or voice.
- No check for service-worker install/offline behavior.

## 13. Testing Assessment

### Actual audit checks

| Check | Actual result |
|---|---|
| Dependency restore | `npm ci` passed |
| TypeScript | `npm run typecheck` passed |
| Unit/integration | `npm test` passed 32/32 |
| Production build | `npm run build` passed |
| Playwright | 4 passed, 4 failed across desktop/mobile after Chromium installation |

The Playwright failures were:

- Physics test looked for `Interactive Physics Simulation Lab`, but the actual heading is simulation-specific.
- Admin test tried to select an Admin role that is absent when auth is disabled locally.

### Missing tests

- Live Gemini/Groq/OpenRouter/Mistral/NVIDIA/Hugging Face/Cohere calls
- Live YouTube/OpenAlex calls
- Live ElevenLabs/Deepgram/Groq/Resend calls
- Supabase Auth signup/signin/profile verification
- Supabase RLS cross-user access
- Real project/material/export persistence across restarts
- Student material ownership/IDOR tests
- Secure quiz grading/session tests
- Partial quiz submission tests
- Student role isolation and project role switching
- Upload signature/type/size tests
- Malformed AI JSON with one-retry repair tests
- PDF/DOCX/PPTX/ZIP/MP4 production download end-to-end tests
- Browser PDF/PNG/SVG export tests
- Voice microphone permissions and browser STT
- Three.js WebGL screenshots and interaction tests
- Mobile upload, export, navigation, and canvas tests
- Accessibility tests
- Offline PWA tests

## 14. Production-Readiness Gaps

1. Replace memory persistence with real durable databases and storage records.
2. Authorize every material and project operation server-side.
3. Make quiz grading server-authoritative.
4. Implement and persist Student Progress Record evidence.
5. Remove hardcoded demo/fixed anatomy/physics/animation content.
6. Implement the missing Problem Visualization Panel.
7. Rework local development ports and proxy configuration.
8. Add strict AI schemas and validation repair retries.
9. Enforce free OpenRouter models.
10. Add live provider and Supabase integration tests.
11. Add dedicated email and voice/audio abuse controls.
12. Add persistent AI, project, export, and quiz indexes in Supabase.
13. Add Storage RLS policies.
14. Split or lazy-load the frontend bundle.
15. Update stale architecture and test reports.

## 15. Prioritized Remediation Plan

### Phase 1: Stop data loss and integrity failures

1. Implement production persistence and local persistence.
2. Repair quiz generation and grading as server-side sessions.
3. Fix material ownership and project ownership across all routes.
4. Persist quiz attempts and blurting evidence.
5. Fix project role switching.

### Phase 2: Restore security and role boundaries

1. Complete Supabase RLS integration and integration tests.
2. Add storage RLS policies.
3. Harden signup compensation and profile verification.
4. Validate audio signatures and upload MIME types.
5. Add dedicated email/rate controls and server-only audit logs.

### Phase 3: Replace non-AI fixed content

1. Remove all fixed demo plans and “Load Schematic Demo.”
2. Replace fixed physics/anatomy models with Zod-validated AI specs and generic renderers.
3. Replace fixed diagram type assumptions with AI-produced layout choices.
4. Add AI validation retry and clear Retry UI.
5. Enforce free-only OpenRouter models.

### Phase 4: Complete requested learning workflows

1. Implement Student Progress Record.
2. Implement Problem Visualization Panel.
3. Complete persistent blurting history.
4. Add student project-specific navigation without role switching.
5. Add real short-film, WebM, and export workflows with provider-independent scope messaging.

### Phase 5: Expand verification

1. Repair Playwright assertions and role setup.
2. Add browser generation/upload/export/auth flows.
3. Add live provider smoke tests behind explicit opt-in credentials.
4. Add RLS, persistence, and quiz security tests.
5. Add accessibility and mobile interaction tests.

## 16. Follow-up Repair Status

The following changes were made after the initial read-only audit:

- **Repaired:** Student quiz grading now uses server-held answer keys, rejects missing/extra answers, and consumes each session once. The student quiz payload no longer exposes answer indexes or explanations.
- **Repaired:** Student Smart Notes rejects material IDs not owned by the active user.
- **Implemented:** `/api/student/progress` and a Progress Record view show quiz and blurting evidence. This is evidence history, not a mastery claim.
- **Implemented:** A Problem Visualization workflow parses givens, unknowns, relationships, ambiguity questions, a generic data diagram, and progressive hints; it does not provide a final answer by default.
- **Repaired:** AI structured outputs receive one schema-validation retry. OpenRouter configurations using a model without the `:free` suffix are rejected before making a provider request.
- **Repaired:** Animation demo plans and domain-specific schematic presets were removed; the canvas renders validated AI scene labels with generic sequence elements. No canned animation is shown when generation is unavailable.
- **Repaired:** Physics projectile motion now stops after landing, parameter changes reset the relevant simulation, wave graphs populate, and wave display frequency matches the measured frequency with an explicit speed assumption.
- **Security follow-up:** Quiz-session rows have no client RLS policy because they contain answer keys. Existing installations must apply `supabase/migrations/002_student_quiz_sessions_server_only.sql`.
- **Verification:** `npm run typecheck`, `npm test` (36 tests), `npm run build`, and `npm run test:e2e` (8 desktop/mobile checks) passed. The build still reports a main JavaScript chunk over 500 kB.

These changes do **not** make the Student Workspace fully complete. Anatomy still uses fixed models, Physics still uses fixed scenarios rather than AI-generated specs, most business data remains in-memory, and live Supabase/provider behavior was not verified with credentials. The app should still be treated as not production-ready.

## 17. Contextual AI Follow-up — 2026-12-20

The implementation after the audit now replaces the previously fixed Physics scenarios and Anatomy models with AI-generated, schema-validated specifications rendered by allow-listed deterministic renderers. It also adds a contextual orchestration endpoint and session memory, and changes diagrams from a fixed layout-type selector to an optional natural-language diagram focus backed by a strict node/connection schema.

Current verification: TypeScript checks passed; 47 server tests passed; the production build and PPTX download smoke passed (105,142-byte PPTX); 8 desktop/mobile Playwright checks passed; `npm audit --audit-level=low` reported 0 vulnerabilities. The build still warns that the Voice Studio chunk is 594.45 kB.

Remaining gaps: AI Call is turn-based rather than streaming; local MP4 films have no narration and Vercel cannot render them; provider and Supabase live behavior and migration/RLS deployment are unverified; project/material/export metadata is not durably persisted across instances; and the browser suite does not exercise live generation, microphone/TTS, upload, or authenticated storage. Do not treat these changes as production deployment or as completion of the full acceptance conversation.

## 18. Staging Integration Follow-up — 2026-12-20

- Work is preserved on `staging/integration-verification`; no commit or push was made.
- Authenticated project, material, and export routes now contain Supabase repository paths, and migration `005_private_storage_policies.sql` adds private per-user Storage RLS.
- Migrations 001–005 were reviewed, but not applied because no Supabase runtime credentials were available to this shell.
- `npm run test:live` is a credential-gated smoke command for Groq, Gemini, and Supabase. It reported `not-tested` for all three integrations in this environment.
- Local typecheck, 47 unit tests, build, 8 desktop/mobile E2E tests, PPTX download validation, and dependency audit passed. Live providers, live authentication, cross-account isolation, microphone/TTS, narrated film rendering, and production deployment remain unverified.
