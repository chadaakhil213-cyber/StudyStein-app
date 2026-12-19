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

The current Anatomy Studio uses fixed specifications and Three.js rendering in `client/src/components/AnatomyStudio.tsx`. The current Physics Studio contains four fixed simulation modes and their numerical integration, controls, telemetry, and canvas graphs in `client/src/components/PhysicsStudio.tsx`. Neither currently requests an AI-generated anatomy or physics specification.

The target architecture, supported specification boundaries, fallback behavior, and staged migration are documented in [STUDYSTEIN_VISUAL_LEARNING_ARCHITECTURE.md](STUDYSTEIN_VISUAL_LEARNING_ARCHITECTURE.md). That document describes a future direction, not implemented functionality.
