# Vercel Deployment Guide

StudyStein is configured to deploy seamlessly to **Vercel** while preserving single-process local development on port `3000`.

## Repository Files for Vercel
- `vercel.json` — Sets `buildCommand: "npm run build:vercel"`, `outputDirectory: "dist/client"`, `maxDuration: 60` on `api/index.ts`, and rewrites `/api/(.*)` -> `/api/index` and `/(*)` -> `/index.html`.
- `api/index.ts` — Exports the compiled Express application (`server/app.ts`) as a Vercel Serverless Function.
- `package.json` — Defines `"build:vercel": "vite build"`.

## Ephemeral Filesystem & Persistence
When `process.env.VERCEL` is truthy:
- Upload/export scratch paths automatically resolve to `/tmp/studystein/*` (`server/db.ts`), avoiding read-only `/var/task` writes.
- Configure **Supabase** (`SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, plus `supabase/migrations/001_initial_schema.sql`) for durable multi-user PostgreSQL persistence and private object storage (`studystein-uploads`, `studystein-exports`). Without Supabase credentials on Vercel, server memory resets on cold starts.

## MP4 Video Rendering on Vercel
- Bundled `ffmpeg-static` renders full H.264 MP4 files in local/container Node environments.
- Because Vercel Serverless Functions cannot run multi-frame FFmpeg video encoding reliably within execution/memory limits, `/api/projects/:id/exports` cleanly refuses server-side `mp4` when `VERCEL=1` unless `RENDER_WORKER_URL` is configured, directing users to **Interactive Film (ZIP)**, **Animated PPTX**, or in-browser **WebM animation recording**.

## Steps to Deploy
1. Import this repository in Vercel.
2. Add desired environment variables from `.env.example` under **Project Settings -> Environment Variables** (never expose secrets in `VITE_*` variables).
3. Run the SQL migration in `supabase/migrations/001_initial_schema.sql` in your Supabase SQL Editor if using Supabase DB/Auth/Storage.
4. Deploy with Vercel's default Node 20/22 runtime.
