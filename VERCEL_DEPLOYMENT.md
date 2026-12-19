# Vercel deployment

StudyStein's production adapter is Vercel Serverless Functions with the Vite client output. This document describes the configured entry points; it does not assert that a deployment or live provider request was tested.

## Repository configuration

- `vercel.json` defines the Vercel build/output and routes API paths to the function.
- `api/index.ts` exports the Express application from `server/app.ts`.
- `npm run build:vercel` builds the Vite client into `dist/client`.
- The Node serverless filesystem and process memory are ephemeral.

## Required production setup

Configure these server-side Supabase values: `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY`. Review and apply migrations `001`–`004` in order, and verify private `studystein-uploads` and `studystein-exports` buckets and policies. Configure Supabase Auth provider and redirect settings separately. The latest migration requires review; no live migration application has been verified.

Add AI and optional integration variables only for the capabilities being enabled. See [ENVIRONMENT_SETUP.md](ENVIRONMENT_SETUP.md) for all currently read variables, secrets, defaults, and external setup prerequisites. After changing environment values, redeploy the Vercel project.

## Important limits

- Without Supabase Auth, production private routes return a configuration error. Supabase setup is not replaced by environment variables alone; migrations, Auth settings, and Storage buckets are also required.
- Project/material/export indexes are currently in-memory, so they are not durable across serverless cold starts. Only quiz and recall evidence paths currently use Supabase persistence.
- Local filesystem storage is scratch storage under `/tmp`; it is not persistent.
- Server-side FFmpeg MP4 rendering is unavailable on Vercel serverless. The Animation Studio exports browser-generated silent WebM; audio narration is preview-only.
- OCR and AI requests may be constrained by serverless execution limits. No background job service is configured.

For general local and production preparation, see [DEPLOYMENT_GUIDE.md](DEPLOYMENT_GUIDE.md).
