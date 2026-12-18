# Architecture

StudyStein uses Vite + React + TypeScript in `client/`, an Express + TypeScript API in `server/`, and SQLite. The API defaults to loopback for local Windows use; the Render Blueprint binds it to `0.0.0.0` behind required shared Basic Auth. Shared validated lesson/output schemas live in `server/types.ts`. Runtime-generated data is excluded from Git; Render paths are redirected to its mounted `/var/data` disk.

## Request flow

1. The browser submits topic, educational details, one natural-language prompt, selected outputs, and optionally extracted-source identifiers.
2. `server/extract.ts` parses PDF/DOCX/PPTX locally or runs OCR on image/scanned files. It stores extracted text with the project and material record, preserving PDF page and PowerPoint slide references when available.
3. `server/ai.ts` sends source text to one server-side AI provider at a time in configured fallback order. The response is parsed and validated by `LessonSchema` before being saved.
4. `server/exports.ts` produces presentation, document, PDF, interactive HTML ZIP, or a scene-based MP4. Each job is recorded as processing/complete/failed in SQLite and checked for a readable non-empty file before becoming downloadable.
5. Downloads are served through an opaque export ID and are resolved only inside the configured export directory.

## Main modules

- `server/index.ts`: input validation, security middleware, API, source ownership, rate limits and protected download route.
- `server/db.ts`: schema setup, path resolution and local storage directories.
- `server/ai.ts`: provider-independent JSON lesson and tutor calls.
- `server/extract.ts`: material extraction and OCR.
- `server/exports.ts`: PPTX/Open XML, PDFKit, DOCX Open XML, FFmpeg MP4 and self-contained ZIP renderers.
- `client/src/App.tsx`: creation workspace, preview/edit, projects, exports, tutor and YouTube discovery.
- `public/sw.js`: app-shell-only PWA cache policy.

## Data model

`projects` stores lesson inputs/validated content; `materials` stores generated storage names, extraction results and source metadata; `exports` stores format, status, file reference, byte count and safe failure reason. Foreign keys cascade on project removal; no remove action is exposed in this milestone. Local mode is single-user and loopback-only. The Render pilot adds shared Basic Auth but still has no user accounts, per-user data isolation, or horizontal scaling; its SQLite and files live on one persistent disk instance.

## Collaboration contracts

- `docs/API_CONTRACTS.md` documents the implemented route schemas and response shapes.
- `docs/DIRECTORY_OWNERSHIP.md` defines lead/UI ownership, protected files, local-data boundaries, and PR rules.
- `docs/ANTIGRAVITY_HANDOFF.md` is the self-contained onboarding brief for coding agents without access to prior chat context.
- `docs/RENDER_DEPLOYMENT.md` documents the Blueprint, disk-backed persistence, access password, and deployment limits.
