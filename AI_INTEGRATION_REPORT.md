# StudyStein AI & External Integration Audit

**Scope:** Server-side AI providers, voice, discovery, email, monitoring, Supabase, and the client-to-provider boundary.
**Verification rule:** A mocked adapter test verifies application behavior, not provider availability. No live provider is marked verified unless a real request succeeded.

## Executive summary

The application has a server-side provider layer for seven text-generation providers and adapters for speech, discovery, email, monitoring, and Supabase. Provider keys are read by server modules; no `VITE_` references or provider-key reads were found in client source. Structured AI outputs are parsed and validated with Zod before use, and OpenRouter model IDs are rejected unless they end in `:free`.

No provider credentials were configured in this environment. No live Gemini, Groq, OpenRouter, Mistral, NVIDIA, Hugging Face, Cohere, Deepgram, ElevenLabs, YouTube, Resend, Sentry, or Supabase request was made. OpenAlex uses a public endpoint, but a generic live request was blocked by DNS resolution (`Could not resolve host: api.openalex.org`). Accordingly, no live integration is reported as verified.

## Integration inventory and status

| Integration | Implementation and safeguards | Verification status |
|---|---|---|
| **Gemini** | `server/ai.ts` uses `@google/genai` Interactions API; server-side `GEMINI_API_KEY`, configurable model, JSON response mode for structured tasks, 55-second SDK timeout, JSON parsing, Zod validation, retry, and provider fallback. `store: false` is set. | **Code inspected; not live-tested.** No key present. No dedicated Gemini adapter test in this pass. The configured default model and free-tier eligibility need confirmation against the live account. |
| **Groq** | OpenAI-compatible chat-completions adapter in `server/ai.ts`; separate Whisper transcription adapter in `server/providers.ts`; 55-second AI timeout, 20-second STT timeout, response parsing, schema validation, retries, and fallback. | **Mock-tested; not live-tested.** Tests cover chat fallback and Deepgram timeout fallback to Groq Whisper. No key present. |
| **OpenRouter** | OpenAI-compatible adapter; authenticated server request; optional referer/title headers; default model ends in `:free`; any configured model without the suffix is rejected before a request. | **Mock-tested; not live-tested.** Tests verify auth headers, JSON mode, fallback after an auth error, and rejection of a non-`:free` model. No key present. Suffix enforcement does not verify current model availability or guarantee an account’s other provider costs are free. |
| **Mistral** | OpenAI-compatible chat-completions endpoint, configurable model, provider-order fallback, timeout/retry and Zod validation for structured tasks. | **Code inspected; not live-tested.** Readiness-flag tests only; no key present. |
| **NVIDIA NIM** | OpenAI-compatible chat-completions endpoint, configurable model, provider-order fallback, timeout/retry and Zod validation for structured tasks. | **Code inspected; not live-tested.** No key present. |
| **Hugging Face** | Router OpenAI-compatible endpoint; accepts `HF_TOKEN` or `HUGGINGFACE_API_KEY`; response JSON is parsed and validated by the task schema. It does not request the OpenAI JSON response mode. | **Code inspected; not live-tested.** No token present. |
| **Cohere** | `/v2/chat` adapter and `/v2/rerank`; bearer auth, timeout, response parsing, structured-output validation, and provider fallback. Reranking is best-effort and falls back to original bounded text on HTTP, timeout, or response failure. | **Code inspected; not live-tested.** No key present. |
| **Deepgram** | `/v1/listen` Nova-2 transcription with media bytes; request/timeout/HTTP/empty-transcript failures fall through to Groq Whisper when configured. Original audio filenames are no longer sent. | **Mock-tested; not live-tested.** Tests cover timeout fallback and explicit HTTP failure. No key present. |
| **ElevenLabs** | Voice capability lookup and `/v1/text-to-speech/:voiceId`; server-side key and configurable voice/model, bounded input, 30-second timeout, audio response, and browser speech fallback when capability lookup fails. Empty audio bodies are rejected. | **Mock-tested; not live-tested.** Tests cover server-configured voice, failed capability fallback, and empty-audio rejection. No key present. |
| **YouTube Data API** | Server-side YouTube Data API v3 search with `safeSearch=strict`; optional duration enrichment; 12-second/8-second timeouts and five-minute query cache. | **Code inspected; not live-tested.** No API key present. |
| **OpenAlex** | Public `/works` search; optional API key and `mailto`, bounded results and ten-minute query cache. Abstract text is reconstructed from the returned inverted index. | **Live test blocked.** A generic query could not resolve `api.openalex.org` in this environment. |
| **Resend** | Server-side `POST /emails`; teacher-only route, validated recipient/content, bounded subject, escaped HTML content, timeout, and response ID validation. Upstream error bodies are not returned to callers. | **Mock-tested; not live-tested.** Tests cover server auth header, malformed 2xx response, and suppression of upstream response content. No key present. |
| **Sentry** | Server-side envelope transport with a validated DSN and bounded timeout. Payload includes fixed generic failure text and route/provider tags, not raw exception messages. | **Unit-tested; not live-tested.** A regression test verifies exception text and email/token-like input are not forwarded. No DSN present. |
| **Supabase** | Server-side JWT resolution, profile role lookup, service-role database operations for quiz/Blurting evidence, and private storage helpers. Browser client uses only the anon key. | **Mock-tested/code-inspected; not live-tested.** No Supabase URL or keys present. No migration was applied. |
| **Ollama** | No code integration or configuration found. | **Not implemented.** |

## Cross-provider behavior

- AI provider order is restricted to the known provider allow-list and de-duplicated; `/api/status` exposes booleans and safe provider names, not key values.
- Structured generation requests JSON where supported, parses JSON, then validates task-specific Zod schemas. Invalid output is retried once with validation feedback; provider HTTP/network failures may be retried and then fall through to the next configured provider.
- `answerQuestion` deliberately returns plain text. Cohere reranking is optional and falls back to bounded original material.
- Rate limiting is present (global API limit and a tighter generation limiter), but uses process-local in-memory state and is not a distributed quota. Generation responses are not generally cached and there is no provider usage/cost accounting.
- OpenRouter enforces only the `:free` suffix. The code cannot guarantee current model availability, provider terms, or free-tier entitlement for other configured providers. Explicit deployment review is required before adding billable credentials.
- Provider response interfaces for discovery and several vendor adapters are TypeScript casts plus runtime guards rather than complete runtime schemas. Malformed results generally become route errors or optional-enrichment fallbacks; live contract compatibility remains unverified.

## Findings and changes in this pass

### High — Provider-backed routes lacked role enforcement

- **Affected:** `server/app.ts` (`/api/generate`, `/api/teacher/quiz`, `/api/teacher/quiz/export`, `/api/share/email`, student evidence/progress, material/project/export routes, voice, tutor, discovery and shared generation routes).
- **Evidence:** Several routes previously called AI or Resend, or read progress, without `requireAnyUser`/`requireTeacher`.
- **Impact:** Anonymous or student callers could access teacher-only quiz/email functions; unauthenticated callers could consume provider quota or retrieve anonymous progress entries.
- **Fix:** Added server-side role middleware to teacher operations and authentication middleware to user/provider-backed operations; generation limiting now also covers tutor and voice calls. Routes retain local development behavior when auth is not configured; production auth-disabled requests receive 503.
- **Verification:** Unit tests confirm unauthenticated progress is rejected and student requests to teacher quiz, lesson generation, and email sharing return 403.

### High — Diagram output was not fully validated

- **Affected:** `server/ai.ts`, `server/types.ts`.
- **Evidence:** Diagram response validation previously accepted unchecked fields/references before generic SVG construction.
- **Impact:** Invalid or unexpected AI data could create malformed relationships or enter the renderer.
- **Fix:** Added bounded `DiagramSpecSchema` validation for node IDs, allow-listed colors, and connection references; generation retries once with schema errors.
- **Verification:** Regression test sends a broken node reference and verifies one corrected-schema retry.

### Medium — Source filenames and audio filenames were included in provider input

- **Affected:** `client/src/components/StudentWorkspace.tsx`, `server/app.ts`, `server/providers.ts`.
- **Evidence:** Source labels used uploaded filenames and Groq Whisper received the audio upload's original filename.
- **Impact:** Filenames can contain names or other unnecessary identifying data.
- **Fix:** AI source context uses ordered generic labels (`Source 1`, etc.); Groq receives `speech.webm`; server material lookups avoid fetching filename fields where they are not needed.
- **Remaining limitation:** Uploaded/pasted text itself is still sent to the chosen provider for grounding and there is no general person-name detector or content-level PII scrubber. Do not upload content containing unnecessary personal data; implement a privacy-preserving review/redaction flow before claiming content-level protection.

### Medium — Error/capability handling could return misleading success

- **Affected:** `server/providers.ts`, `server/sentry.ts`.
- **Evidence:** A 2xx Resend response without a message ID used to return the fallback ID `"sent"`; an empty ElevenLabs response could be served as audio; Sentry forwarded exception messages.
- **Impact:** The UI could report false success or attempt unusable audio; exception text may contain student data or secrets.
- **Fix:** Reject malformed Resend success and empty TTS responses, report browser TTS unless ElevenLabs capability lookup succeeds, omit raw exception messages from Sentry, and do not echo Resend error bodies.
- **Verification:** Focused mocked/unit tests cover each behavior.

### Medium — Profile role policy required a non-recursive database check

- **Affected:** `supabase/migrations/004_profiles_rls_role_guard.sql`.
- **Evidence:** Migration 001's profile update policy queries `profiles` from its own policy expression, which can recurse under RLS.
- **Impact:** Profile self-updates may fail with an RLS recursion error or make role protection unreliable.
- **Fix:** Added a fixed-search-path `SECURITY DEFINER` function that checks the caller's current role; the replacement policy requires role preservation.
- **Verification:** SQL was reviewed only. Migration 004 has not been applied or exercised against PostgreSQL.

### Medium — Durable data persistence is incomplete

- **Affected:** `server/db.ts`, `server/app.ts`, Supabase migrations.
- **Evidence:** Projects, materials, exports, and generated project data are stored through in-memory maps/local filesystem paths. Supabase-backed persistence is implemented for quiz and Blurting evidence, not the complete workspace.
- **Impact:** Vercel serverless memory and temporary files are not durable across invocations; users can lose projects/materials/exports even when Supabase auth is configured.
- **Recommendation:** Implement and test durable Supabase repository operations for projects/materials/exports before production use. Do not describe the current system as fully persistent.

### Medium — Provider usage limits and costs are not tracked

- **Affected:** `server/app.ts`, `server/ai.ts`.
- **Evidence:** Rate limiters are in-memory and there is no provider usage/cost accounting or general AI response cache.
- **Impact:** Multiple serverless instances can exceed intended per-user/provider quotas; free-tier eligibility is not enforced for all providers.
- **Recommendation:** Add distributed per-user/provider quotas and usage accounting before exposing high-volume production credentials. Continue to keep provider keys server-side.

## Configuration and secret boundary

- The environment template lists server-side keys; client source has no `VITE_` variables or provider-key reads.
- `server/supabase.ts` uses the service-role key only server-side; client auth uses the anon key through the server-backed API flow.
- A safe environment presence check found every configured key absent: Gemini, Groq, OpenRouter, Mistral, NVIDIA, Hugging Face, Cohere, Deepgram, ElevenLabs, YouTube, OpenAlex key, Resend, Sentry, and all Supabase keys. Values were never printed.
- `Ollama` is not present in `.env.example` or provider code.

## Tests and exact results

Current code-level validation after this pass:

| Check | Result |
|---|---|
| TypeScript typecheck | Passed (`npm run typecheck`) |
| Server unit tests | Passed (55 tests across 7 files; latest run before the last teacher-role assertion was added) |
| Browser tests | Passed (8/8 desktop and mobile, on the prior code state before the newest auth middleware changes) |
| Production build | Passed on the prior code state; bundle warning remains: `VoiceStudio`-named chunk is 632.53 kB minified / 162.25 kB gzip and contains Three.js |
| Dependency audit | Passed on the prior code state: `npm audit --audit-level=low`, 0 vulnerabilities |
| OpenAlex live request | Blocked by DNS resolution failure |
| Live provider/Supabase calls | Not run; credentials absent |

The final unit, browser, build, and dependency checks must be rerun after the latest authorization changes before release.

## Required manual verification

1. In a staging Supabase project, verify the migration history, apply only migrations 002–004 in order if their prerequisites are satisfied, and inspect effective RLS policies; do not rerun migration 001 on an initialized project.
2. With two separate authenticated test users, verify quiz session/grade and Blurting inserts, `GET /api/student/progress` isolation, quiz answer-key denial through the anon client, and role-preserving profile updates.
3. Verify private upload/download/delete ownership and signed URLs with the service role; test failure recovery without leaving a stale database record or orphaned object.
4. Configure one provider at a time through the secure server environment. Send a non-personal, generic prompt and verify successful request, response shape, timeout/429/401 handling, fallback order, and provider-specific free-tier/billing terms. Do not copy credentials into test output.
5. Test `YOUTUBE_API_KEY`, ElevenLabs/Deepgram/Groq, Resend and Sentry in their respective staging environments. Confirm rate limits and inspect provider dashboards for usage.
6. Confirm the application’s uploaded source text does not contain unnecessary student names or identifiers until a content-level privacy filter is implemented.
