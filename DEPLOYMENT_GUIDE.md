# Deployment guide

StudyStein uses a React/Vite client and an Express API. The supported production entry point is Vercel (`api/index.ts`); local development uses the same Express application in Node. This guide describes prerequisites, not a claim that a deployment has been run or a production service verified.

## Local Node development

Requirements: Node.js 20+ and npm.

```sh
cp .env.example .env
npm install
npm run dev
```

`npm run dev` builds the client/server and serves the Express application on `PORT` (default `3000`). Configure at least one server-side AI provider key to use AI-generation features. Without a provider, the app reports a clear configuration error rather than showing demo content.

Before sharing changes, run:

```sh
npm run typecheck
npm test
npm run test:e2e
npm run build
```

## Vercel

1. Import the repository and select the supported Node runtime.
2. Keep the configured Vercel build command and output directory from `vercel.json`; `npm run build:vercel` builds the Vite client while `api/index.ts` provides the serverless API entry.
3. Configure `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY` on the server. Production private routes reject unauthenticated/local-only access.
4. Review and apply the SQL migrations in `supabase/migrations/` in order. The current repository includes migrations `001`–`004`; `004_profiles_rls_role_guard.sql` requires review before applying. These migrations have not been verified against a live Supabase project in this task.
5. Confirm the private `studystein-uploads` and `studystein-exports` Storage buckets and their policies are configured. Configure Supabase Auth providers, email confirmation, and allowed redirects in Supabase settings.
6. Add only the optional AI/provider keys needed for enabled capabilities. Use [ENVIRONMENT_SETUP.md](ENVIRONMENT_SETUP.md) for variable names, scope, and service prerequisites. Never use `VITE_*` for secrets.
7. Redeploy after changing environment variables. Verify `/api/health`, `/api/status`, sign-in, a protected route, and a single AI request in a secured staging environment before public use.

Vercel filesystems and process memory are ephemeral. Current project/material/export indexes are in-memory; local file paths are scratch space, and broader project/material/export database persistence is incomplete. Only the student quiz/recall evidence paths currently use Supabase persistence. Do not promise durable project history based on these current routes.

## Capability and export limits

- AI generation requires at least one correctly configured provider. `/api/status` reports key presence, not successful connectivity, model access, or free-tier quota.
- The AI 3D Explorer emits bounded schematic primitives, not curated or scientifically verified GLB/glTF assets.
- The Simulation Lab supports only pendulum, projectile, wave-superposition, and normalized-orbit models; it is not a general solver.
- Animation previews use browser Canvas and may use browser speech synthesis. The full-sequence WebM export contains no narration audio. MP4 is not offered for this browser-generated animation.
- The server-side FFmpeg MP4 exporter is not supported on Vercel serverless functions. Use browser WebM or the existing Interactive HTML ZIP where available; do not configure a separate paid/background rendering host.
- OCR runs through the bundled Tesseract.js path, is computationally expensive, and may be constrained by serverless time/memory limits. No external OCR key is required.

## Rollback and data safety

Do not apply destructive schema changes or delete existing user records as part of deployment. Back up the Supabase project before applying reviewed migrations. Keep the previous Vercel deployment available for rollback, and treat local uploads/exports as disposable unless separately backed up.
