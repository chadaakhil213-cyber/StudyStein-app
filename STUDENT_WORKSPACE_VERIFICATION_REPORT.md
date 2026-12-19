# Student Workspace Second-Stage Verification

Date: 2026-12-19
Branch: `audit/studystein-technical-audit`
Scope: Supabase schema/persistence paths, AI provider adapters, Anatomy Studio, Physics Studio, client bundle size, and recent security-sensitive changes.

## Verified working

- **Local build and browser flows:** the baseline branch built successfully before this pass. Workspace-level lazy loading emits a 260.60 kB entry chunk (80.21 kB gzip), 41.94 kB Student Workspace chunk, and 26.23 kB Teacher Workspace chunk. The previous single entry chunk was 962.35 kB (256.70 kB gzip), so the entry itself is 72.9% smaller. The final build also emits a 632.53 kB shared studio chunk (162.25 kB gzip) and Vite warns that it exceeds 500 kB. Anatomy is statically included in workspace code so its renderer is available reliably; it is not independently deferred until the Anatomy tab.
- **Local AI adapter tests:** mocked OpenRouter/Groq HTTP responses verify bearer-header construction, JSON response mode, `:free` model selection, schema parsing, auth-error fallback, and timeout retry/fallback. These are adapter tests, not live provider verification.
- **Gemini timeout configuration:** the Google GenAI SDK supports `httpOptions.timeout`; the adapter now configures the shared 55-second request timeout. No live Gemini auth or model call was made.
- **Quiz retry safety:** a mocked Supabase route test reproduces failure to close a quiz session after its grade is saved, then verifies a retry can recover the saved grade.
- **Dependency audit:** `npm audit --audit-level=low` reported 0 vulnerabilities at the time of this check.
- **Client-key configuration check:** `GEMINI_API_KEY`, `OPENROUTER_API_KEY`, and Supabase URL/anon/service-role environment variables were all absent in this environment. The client includes provider variable *names* as `.env` setup placeholders; no credential values or common token-format matches were found in source/bundles. No credential values were printed.
- **Supabase migration relationship:** migration 001 creates `student_quiz_sessions`, enables RLS, and leaves it without an authenticated-user policy; 002 drops the earlier owner policy if present. With RLS enabled and no client policy, browser clients cannot read the quiz JSON/answer key. The server uses the service-role client for authenticated persistence, which bypasses RLS and must remain server-only.

## Fixed during this pass

- Added a server-side Gemini SDK HTTP timeout of 55 seconds, matching the OpenAI-compatible provider timeout budget.
- Made stored quiz grading recoverable after a partial failure: migration 003 adds `quiz_attempts.grade_result`; grading saves the response with the attempt, and a retry returns that response and retries quiz-session cleanup. The migration is additive and uses `ADD COLUMN IF NOT EXISTS`.
- Lazy-loaded student and teacher workspaces, reducing the entry bundle from 962.35 kB to 260.60 kB. Anatomy itself remains in the workspace dependency graph rather than a separate lazy boundary.
- Removed the nested Anatomy lazy boundary after it reproducibly remained on its loading fallback in desktop Playwright despite a successful chunk response. Kept student/teacher workspace splitting; desktop and mobile browser suites now pass. This trades an independent Anatomy download boundary for reliable navigation, and the final build still has a 632.53 kB large-chunk warning.
- Corrected misleading orbital telemetry: the model uses normalized values, not calibrated AU or physical energy units. The display now labels normalized units and the notes clarify the pendulum’s 1 kg energy-graph assumption and the illustrative, uncalibrated projectile drag coefficient.
- Added an Anatomy Studio scope note explicitly warning students that the fixed primitive models are simplified illustrations, not accurate/to-scale medical references. The browser test now opens the lazy-loaded studio and checks for this warning.

## Blocked by missing credentials

- **Supabase live verification:** no Supabase URL, anon key, or service-role key was configured. No migration was applied and no live query was made. Consequently, schema compatibility against the actual hosted project, actual RLS behavior, insertion of quiz/blurting rows, progress reads, and live database recovery remain unverified.
- **Gemini/OpenRouter live verification:** no Gemini or OpenRouter key was configured. Authentication, real model availability, provider-specific JSON-mode behavior, latency/timeouts, quota failures, and live fallback were not tested. No external provider request was attempted.
- **GitHub-hosted code scanning and secret scanning tools:** no repository-local scanner tool was available in this session. `npm audit` is the available dependency advisory check; the local source/bundle scan is not a replacement for GitHub Secret Scanning or CodeQL.
- GitHub Secret Scanning was explicitly queried and returned HTTP 404 because it is disabled for this repository. No CodeQL checker was available in the current tools.

## Needs manual testing

### Supabase verification (staging project only)

1. Confirm migration 001 has already been applied. Do not rerun it against an initialized project: it creates policies without `IF NOT EXISTS` and is not generally rerunnable.
2. Apply migrations 002 and 003 in order. Both are additive/security-tightening changes; 002 drops only the named quiz-session policy, and 003 adds a nullable JSONB column. Do not apply 002 if the `student_quiz_sessions` table from 001 does not exist; first establish the schema state.
3. Use a student account to generate and submit one quiz; verify one row is created in `quiz_attempts`, with `quiz_session_id` and `grade_result`, and the corresponding `student_quiz_sessions` row is removed.
4. Repeat with Blurting; verify `blurting_sessions` contains only that user’s row and that `GET /api/student/progress` returns both evidence types for the signed-in user.
5. Using the public anon/authenticated client (not the service role), verify direct select/insert/update/delete on `student_quiz_sessions` returns no rows or permission denial. Verify a second student cannot read the first student’s progress or evidence.
6. In a staging-only test, cause a session-delete failure after a grade insert, retry the same submission, confirm the exact stored grade is returned, and confirm the session is cleaned up when service access recovers.
7. Verify migration 002 against the actual policy inventory and confirm no differently named policy grants client access to the answer-key table.

### AI provider verification (server environment only)

- Configure one provider at a time in a protected staging environment, never in `VITE_*` variables. Verify one valid structured request, one invalid JSON/schema response and retry, a 401/403, a 429/quota response, a timeout, and configured-provider fallback.
- Confirm production provider models are enabled for the account and that OpenRouter model IDs end in `:free`. Confirm generated outputs and error responses do not disclose secrets.
- Check the built client and browser network requests for any server credential. Keys should appear only in server-to-provider traffic.

### Anatomy and Physics

- Have a qualified science reviewer validate current fixed Anatomy structure names, details, and geometry before teaching use. The models are hand-built Three.js primitives, not source-verified anatomical assets; no anatomy accuracy is claimed.
- Review simulation assumptions and graph values against textbook calculations, especially the illustrative drag coefficient and normalized orbit. These remain preset simulations; no AI-generated physics specification is implemented.

## Physics specification design (not implemented)

For safe future expansion, model AI output as a constrained request, not executable simulation logic:

1. Define a discriminated Zod union for supported IDs only (`pendulum`, `projectile`, `wave`, `orbit`), with each concept's allowed parameter names, explicit units, numeric bounds, initial conditions, and renderer ID.
2. Reject unknown concepts, missing/extra parameters, non-finite/out-of-range values, incompatible units, and invalid initial states before rendering. Keep equations and numerical methods in reviewed deterministic solver functions keyed by the allow-listed concept; never evaluate model-provided equations or code.
3. Validate solver outputs for finiteness, unit consistency, and domain constraints before display. Test each concept against known boundary cases and analytic/reference values independently of AI.
4. Only after the schema and deterministic solvers have such tests should an AI endpoint be allowed to select a supported spec. It should not create a new equation, solver, mesh, or arbitrary diagram.

No AI-generated simulation feature is claimed in this pass.

## Not implemented

- AI-generated validated Anatomy mesh/model specifications or sourced, scientifically reviewed anatomy assets.
- AI-generated Physics specifications. Supported simulations remain the four fixed deterministic presets (pendulum, projectile, wave, and normalized orbit); there is no general AI-to-simulation execution path.
- Durable Supabase persistence for the platform’s broader projects, materials, and exports. The newly verified paths only concern quiz and Blurting evidence; other records still rely substantially on in-memory state.
- Automated live Supabase RLS/migration tests or live Gemini/OpenRouter tests. These require explicitly configured staging credentials and opt-in integration-test infrastructure.
- Code splitting inside the Anatomy chunk itself. Its 594.84 kB chunk is delayed but remains large.
- Sourced and scientifically reviewed anatomical mesh assets; current models are hand-built Three.js primitives and have not been independently validated for anatomical accuracy.

## Security and production-readiness notes

- Quiz answer keys are stored in `student_quiz_sessions`. Keep that table under RLS with no client policy; only server-side service-role operations should access it. Never add the service-role key to client configuration.
- `quiz_attempts` and `blurting_sessions` have owner RLS policies in migration 001. Server progress queries also filter `user_id`. These policies were inspected, not exercised against a live Supabase project.
- Authenticated production persistence intentionally fails with HTTP 503 when service-role credentials are missing; local unauthenticated development uses process memory, so local records are not durable.
- A score insert can succeed while quiz-session deletion fails. The new saved-result retry recovers the user response and attempts cleanup on retry, but live outage behavior still needs the staging test above.
- All four preset Physics models continue to compute values deterministically in the browser. The AI system does not generate executable code or simulation state.

## Exact checks run during this pass

| Check | Result |
|---|---|
| Baseline production build before changes | Passed; main entry JS 962.35 kB, gzip 256.70 kB |
| Final production build | Passed; entry JS 260.60 kB, gzip 80.21 kB; Student Workspace 41.94 kB; Teacher Workspace 26.23 kB; shared studio chunk 632.53 kB (162.25 kB gzip), above Vite's 500 kB advisory threshold |
| `npm run typecheck` | Passed; server and client TypeScript checks exited 0 |
| `npm test` | Passed; 5 test files, 40/40 tests |
| `npm run test:e2e` | Passed; 8/8 browser tests across desktop and mobile after removing the nested Anatomy lazy boundary |
| `npm audit --audit-level=low` | Passed; 0 vulnerabilities |
| Credential availability probe | Supabase/Gemini/OpenRouter credential presence all false; values not displayed |
| Live Supabase/provider calls | Not run; credentials unavailable |
