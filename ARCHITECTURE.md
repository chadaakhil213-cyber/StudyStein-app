# Architecture

StudyStein uses Vite + React + TypeScript in `client/`, an Express + TypeScript API in `server/`, Supabase for configured authentication/storage, and process-local stores for some project, material, and export metadata. Shared validated schemas live in `server/types.ts` and `server/orchestration.ts`. Runtime-generated files are kept under `data/` and `storage/` locally and excluded from Git.

## Request flow

1. The Student Workspace sends a natural-language request, active topic/grade/module, current source excerpt, and a session UUID to `POST /api/orchestrate`.
2. The server loads at most eight recent turns and bounded session metadata, then classifies the request against a Zod intent schema. Requests with insufficient context return a clarification instead of running a guessed workflow.
3. The intent router reuses existing generation services: Groq-first notes, quiz and tutor text; Gemini-first problem visualisation, diagrams and animation plans; editable PPTX exports through `pptxgenjs`; voice capabilities through the configured STT/TTS providers; and real OpenAlex/YouTube search.
4. Signed-in session memory is stored in Supabase `learning_sessions` with row-level security and a 30-day expiry. Local unauthenticated development uses a process-local, expiring map. Source text is supplied only for the current request and is not copied into session memory.
5. `server/exports.ts` produces editable presentations and, on a local Node host, scene-based MP4. MP4 currently has no narration audio and is unavailable on Vercel. Downloads use existing opaque export IDs and path checks.

## Main modules

- `server/index.ts`: input validation, security middleware, API, source ownership, rate limits and protected download route.
- `server/db.ts`: process-local project/material/export stores and local storage directories; this is not a durable SQLite implementation.
- `server/ai.ts`: provider-independent JSON generation, provider preference order, and structured intent interpretation.
- `server/orchestration.ts`: strict intent and memory schemas, bounded session memory updates, and capability metadata.
- `server/extract.ts`: material extraction and OCR.
- `server/exports.ts`: PPTX/Open XML, PDFKit, DOCX Open XML, FFmpeg MP4 and self-contained ZIP renderers.
- `client/src/App.tsx`: creation workspace, preview/edit, projects, exports, tutor and YouTube discovery.
- `public/sw.js`: app-shell-only PWA cache policy.

## Data model

Authenticated projects, materials, exports, quiz/blurting records, and orchestration session memory use Supabase when service-role credentials are configured. The server also retains a local fallback for development. Apply migrations `001` through `005` in order; migration `005_private_storage_policies.sql` adds private per-user Storage object policies. Migration compatibility is not live-applied until Supabase staging credentials are available. Session memory retains a short topic summary, recent turns/questions, corrections, and generated output references—not uploaded source documents—and expires after 30 days. Local unauthenticated mode remains process-local.

## Current capability boundaries

- AI Call is turn-based recording/transcription followed by a tutor response and TTS/browser speech. It is not a live streaming voice call.
- PPTX generation creates editable PowerPoint files. The orchestrator returns a download for generated presentations.
- Local MP4 export creates a captioned scene film without narration. Narrated short-film production and serverless video rendering are not implemented.
- Physics simulations use AI-selected, Zod-validated specifications for pendulum, projectile, wave, net-force, or simple-resistor-circuit models. Reviewed deterministic equations and a generic canvas renderer compute the displayed motion; unsupported systems ask for clarification rather than running model code.
- The 3D Explorer renders AI-generated, bounded component data through an allow-listed set of Three.js primitives. Commercial-product scenes are schematic unless grounded in supplied source material; exact part specifications are not verified.
- Educational diagrams use AI-generated node and connection data validated by `DiagramVisualSchema`, then render through the server's fixed SVG template. The student can describe the relationship or focus in natural language; there is no hardcoded list of diagram types.
