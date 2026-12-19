# Security Model & Controls

## Secret Management
- All private keys (`GEMINI_API_KEY`, `GROQ_API_KEY`, `OPENROUTER_API_KEY`, `MISTRAL_API_KEY`, `NVIDIA_API_KEY`, `HF_TOKEN`, `COHERE_API_KEY`, `YOUTUBE_API_KEY`, `ELEVENLABS_API_KEY`, `DEEPGRAM_API_KEY`, `RESEND_API_KEY`, `SENTRY_DSN`, `SUPABASE_SERVICE_ROLE_KEY`) are read exclusively on the server (`server/` and `api/index.ts`).
- `VITE_*` client bundle variables are unused for secrets. `/api/status` exposes only boolean readiness flags (`true`/`false`), never secret values or prefixes.
- `.env` and `.env*.local` are gitignored; `.env.example` contains variable names only.
- Sentry error reporting (`server/sentry.ts`) scrubs bearer tokens, API keys, and DSN substrings before sending diagnostic envelopes.

## Authentication & Authorization (Supabase + RLS)
- Schema and Row-Level Security policies live in `supabase/migrations/001_initial_schema.sql`.
- Apply `supabase/migrations/002_student_quiz_sessions_server_only.sql`, `003_recoverable_quiz_grades.sql`, and `004_profiles_rls_role_guard.sql` to existing Supabase installations, in order. Quiz sessions contain answer keys and intentionally have no client RLS policy; only the trusted service role reads or writes them. Migration 003 adds a nullable stored grade result for safe retry recovery. Migration 004 replaces the profile-role update policy with a fixed-search-path security-definer check to avoid self-referential RLS evaluation.
- Optional Supabase Auth tokens are verified server-side via `resolveAuthContext(req)` using `Authorization: Bearer <token>`, stored in JS memory only (`client/src/api.ts`), never `localStorage`.
- `profiles.role` is protected against self-escalation in RLS `WITH CHECK` policies.
- User ownership checks (`assertProjectOwnership`, `materialRow.owner_id`, `exportRow.owner_id`) enforce per-user isolation on reads, updates, deletes, and export downloads when authentication is active. Material IDs submitted without a project ID are still checked against the authenticated owner.
- AI requests use generic source labels rather than uploaded filenames; speech-to-text uploads use a generic filename. Uploaded/pasted document contents may themselves contain personal data and are sent to the configured AI provider for the requested task; no general name-detection scrubber is implemented.
- Sentry receives route/provider metadata and a generic failure message only; raw exceptions are not transmitted. Provider response bodies are not included in Resend errors returned to callers.

## Student Quiz Anti-Bypass Rule
- `POST /api/student/quiz` explicitly rejects requests containing `difficulty` or `intensity` fields (`HTTP 400`).
- Difficulty (`foundational`, `balanced`, `challenging`) is derived server-side from `studyMode`, source text density, and stored user accuracy history.
- Quiz submissions send only the quiz session ID and chosen indexes. The server grades against its stored key, rejects incomplete/extra answers, consumes a session once, and records quiz evidence. The Progress Record exposes quiz and blurting evidence; it does not infer mastery from page visits.
- Problem-visualization output is validated as data (including diagram coordinates and node references) and rendered with fixed React/SVG elements; model output is never executed as code, HTML, or SVG.

## Upload, Export & HTTP Hardening
- `helmet` configures strict security headers (`frameguard: false` + `frameAncestors` for AI Studio iframe compatibility, `X-Content-Type-Options: nosniff`, `objectSrc: 'none'`).
- File uploads enforce extension allowlists (`.pdf`, `.docx`, `.pptx`, `.jpg`, `.jpeg`, `.png`), binary magic-byte header verification, 20 MB per-file caps, and UUID-generated filenames.
- Export downloads resolve paths strictly within `exportDir` (path-traversal guarded) or redirect via short-lived signed Supabase Storage URLs.
- Rate limiters protect `/api/*` (`120 req/min`) and AI generation endpoints (`24 req / 15 min`).
