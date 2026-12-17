# Architecture

StudyStein uses Vite + React + TypeScript in `client/`, a loopback-only Express + TypeScript API in `server/`, and a local SQLite database. Shared validated lesson/output schemas live in `server/types.ts`. Runtime-generated data is kept under `data/` and `storage/` and excluded from Git.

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

`projects` stores lesson inputs/validated content; `materials` stores generated storage names, extraction results and source metadata; `exports` stores format, status, local file reference, byte count and safe failure reason. Foreign keys cascade on project removal; no remove action is exposed in this milestone. Authentication and user isolation are intentionally not implied: this is a single-user local prototype and binds only to loopback by default.
