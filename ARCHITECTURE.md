# Architecture

StudyStein is a React 19 + Vite client backed by an Express + TypeScript API. The client lives in `client/`; API routes and provider integrations live in `server/`. `server/index.ts` runs the local Node server, while `api/index.ts` exposes the app to Vercel.

## Runtime boundaries

- `client/src/App.tsx` selects the authenticated workspace; `StudentWorkspace.tsx` and `TeacherWorkspace.tsx` compose the feature studios.
- `server/app.ts` owns input validation, authentication/role gates, rate limits, API routes, and response/error handling.
- `server/ai.ts` routes generation to configured server-side AI providers and validates structured results with schemas from `server/types.ts`.
- `server/providers.ts` contains voice, discovery, and email adapters; `server/supabase.ts` handles server-side Supabase Auth, database, and private Storage access.
- `server/exports.ts` implements the supported file exporters; `server/extract.ts` parses uploaded learning materials.
- No model-generated JavaScript, HTML, or executable SVG is an intended extension point. Generated content must remain data that passes a schema and is consumed by a fixed renderer.

## Persistence

`server/db.ts` currently provides in-process map-backed project/material/export state and local filesystem paths; it is not a durable SQLite repository. Supabase is configured for Auth, private Storage helpers, and student quiz/Blurting evidence, but broader projects, materials, and exports do not yet have end-to-end durable Supabase repository operations. Vercel serverless memory and temporary files must not be treated as persistent storage.

Database schemas and row-level policies are in `supabase/migrations/`. Read `SECURITY.md` and `STUDENT_WORKSPACE_VERIFICATION_REPORT.md` before applying migrations; live policy behavior requires staging verification.

## Visual learning studios

The 3D workspace has two modes: the legacy fixed Anatomy models, rendered by Three.js in `client/src/components/AnatomyStudio.tsx`, and the AI 3D Explorer in `Explorer3DStudio.tsx`/`Explorer3DScene.tsx`. `POST /api/visualizations/3d/spec` validates bounded scene data in `server/types.ts`; the client renders only allow-listed Three.js primitives, plain-text labels, and relationships. This is a schematic renderer, not a catalog of verified scientific assets. Unsupported topics use a text fallback.

The Simulation Lab adds `POST /api/simulations/spec`, which can select only pendulum, projectile, wave, or orbit models. `server/simulationMath.ts` holds deterministic, range-checked equations used by the existing UI, while `PhysicsStudio.tsx` owns controls, integration, telemetry, and graphs. AI does not supply executable formulas. These four models are not a general-purpose simulation engine.

`AnimationStudio.tsx` renders validated primitives and motion to Canvas with scene captions. Browser speech is preview-only; the full-sequence WebM export contains no audio. `ProblemVisualizer.tsx` accepts image OCR through the temporary, authenticated `/api/problem/ocr` route, and requires the learner to review the extracted text. The implementation status, supported boundaries, and remaining architecture work are recorded in [STUDYSTEIN_VISUAL_LEARNING_ARCHITECTURE.md](STUDYSTEIN_VISUAL_LEARNING_ARCHITECTURE.md) and [STUDYSTEIN_VISUAL_ENGINE_REPORT.md](STUDYSTEIN_VISUAL_ENGINE_REPORT.md).
