# Development Status

**Milestone:** local-first StudyStein prototype with tested export pipelines

**Status:** core local workflows build and pass automated checks. Provider-backed generation remains unavailable until keys are configured locally.

## Contextual Orchestration Update — 2026-12-20

- Added a natural-language `/api/orchestrate` endpoint and Student Workspace composer. It classifies requests against a strict schema, uses active topic/grade/module, recent conversation and source excerpts, asks for clarification on low-confidence or context-free requests, and dispatches supported requests into existing tutor, notes, quiz, animation-plan, diagram, problem-visualization, discovery, voice-capability, and editable-PPTX workflows.
- Provider preference is task-specific: Groq-first for intent, notes, quiz, and tutoring text; Gemini-first for problem visualisation, diagrams, and animation plans. Configured fallback providers continue to follow `AI_PROVIDER_ORDER`.
- Added bounded session memory with a 30-day expiry. Signed-in sessions persist in Supabase `learning_sessions` under migration 004 and RLS; local unauthenticated sessions remain process-local. Uploaded source text is request-scoped and is not stored in that memory.
- Added pattern-based redaction for email addresses, phone numbers, names introduced by “my name is”, and address phrases before AI prompts and session storage.
- Replaced the fixed Physics Studio examples with AI-generated, schema-validated pendulum/projectile/wave/force/circuit specs and deterministic allow-listed renderers with parameter controls, measurements, and graphs.
- Replaced the fixed Anatomy model collection with a general AI 3D Explorer using validated component hierarchies, allow-listed Three.js primitives, selection/visibility controls, rotation/zoom/pan, and exploded view. Product-specific specifications are not asserted without source material.
- Replaced the fixed diagram layout selector with a natural-language focus field and a strict schema for AI-generated diagram nodes and connections.
- AI Call is still recorded turn-by-turn rather than streaming. Local MP4 export is a scene-based silent film, not a narrated film; it is unavailable on Vercel. Live provider calls, Supabase migration application, production deployment, and real microphone/TTS interaction were not verified in this environment.

## Staging Integration Update — 2026-12-20

- Added authenticated Supabase repository paths for projects, materials, and exports, while retaining the local process store for unauthenticated development.
- Added migration `005_private_storage_policies.sql` for per-user private upload/export objects.
- Added `npm run test:live`, a credential-gated smoke script for Groq, Gemini, and Supabase. The current shell reported all integrations `not-tested` because credentials were absent.
- Live provider, migration/RLS, Storage, authenticated cross-account, voice, and deployment verification remain blocked until credentials are available in a runtime environment.

## Implemented

- React + TypeScript + Vite UI and Express + TypeScript API; authenticated projects, materials, and exports use Supabase repositories when configured, while unauthenticated local development uses process-local stores.
- Topic-only, material-only, topic-plus-material, and pasted-text input; editable lesson preview, slide edits, local projects, export centre, tutor, and official YouTube API interface.
- PDF, DOCX, and PPTX extraction; per-page PDF text references; OCR paths for images and scanned PDF pages, with a 12-page OCR cap.
- Genuine PPTX, native-animation PPTX markup, PDF, DOCX, H.264 MP4 scene film, and self-contained interactive HTML ZIP export pipelines. Export records distinguish processing, success, and failure; download routes validate generated file size and content.
- Server-side Gemini → Groq → OpenRouter fallback adapters, schema validation, request timeouts, and explicit no-key errors; official YouTube Data API v3 search with in-memory cache.
- Upload size/type/signature validation, generated storage names, local persistence, API rate limits, security headers, loopback CORS, key-free `.env.example`, and project/storage ignore rules.
- Original SVG brand assets plus generated 192px, 512px, and maskable PWA icons.
- Windows setup, architecture, configuration, security, skill review, and status documentation.

## Verification performed

- **PASSED:** `npm.cmd run typecheck` (server and client TypeScript).
- **PASSED:** `npm.cmd test` — 22 unit tests across 6 files, including PPTX generation/native animation markup, PDF/DOCX/ZIP/MP4 output, extraction, and provider-secret/status behavior.
- **PASSED:** `npm.cmd run build` — TypeScript server build and Vite production bundle.
- **PASSED:** `npm.cmd run test:e2e` — 4 Playwright checks across Chromium desktop and mobile projects.
- **PASSED:** `npm.cmd audit` — 0 vulnerabilities reported.
- **PASSED:** `npm.cmd run test:download` — production build followed by an HTTP PPTX download test; the downloaded 105,142-byte file passed content validation.
- **PASSED:** local HTTP smoke checks for the production UI, `/api/health`, manifest, and PWA icon; all returned successfully. With no AI key configured, `/api/generate` correctly returns HTTP 503 rather than fabricated content. `/api/status` exposes readiness flags only, not secret values.
- **PASSED:** generated PWA PNG dimensions validated at 192×192 and 512×512 (regular and maskable variants); MP4 output decoded successfully with bundled FFmpeg validation.
- **PASSED:** project ignore rules keep `.env`, local SQLite data, uploads, exports, build output, dependencies, and test artifacts out of Git. `.env.example` contains empty API-key values.
- **PASSED:** reviewed the account-wide Git root `C:\Users\akcha` and left it untouched; repository initialization and staging are restricted to the StudyStein project directory.

## Not verified / limits

- Live Gemini, Groq, OpenRouter, YouTube API generation/search, and tutor calls were **not tested** because no provider keys were configured; no secret values were read.
- OCR of image/scanned-PDF fixtures was **not tested**. English recognition data may need to download on first OCR use.
- Native PowerPoint animation markup is present and unit-tested in Open XML, but actual playback in Microsoft PowerPoint/LibreOffice is **not verified**.
- MP4 encoding and decode validation passed. The current film is caption/scene-led and has **no narration audio**.
- DOCX/PPTX exports pass structural automated checks, but opening them in all Microsoft Office versions is not manually verified.
- User authentication, multi-user/remote deployment hardening, project delete/rename, export delete, a parameter-editing Animation Studio, audio narration, richer diagrams, and YouTube duration enrichment are unfinished.
- Skills from the requested VoltAgent catalog were reviewed selectively; compatible guidance was adapted into practice/documentation. No upstream repository-wide installation was performed.

## GitHub

The requested private repository is <https://github.com/chadaakhil213-cyber/StudyStein-app>. The initial source commit is pushed to `main`; the unrelated account-wide Git root remains untouched.
