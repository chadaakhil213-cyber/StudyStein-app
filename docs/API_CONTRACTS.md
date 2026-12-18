# StudyStein API Contracts

**Contract revision:** 1 (implementation-matched)

**As-of commit:** `4dc6646a3425614715f1f81554b566da05ca2f9e`

**Owner:** Manus lead developer. If an API change is needed, propose the request/response change in the PR first; do not silently change the client-server contract.

These contracts describe the routes implemented in `server/index.ts`, not future product promises. Keep this document synchronized with route schemas and client callers. All IDs are UUID strings unless noted. Unless a route returns a download, responses are JSON. Error bodies use `{ "error": string }`; validation errors may also include Zod's flattened `details`.

## Base URL, trust boundary, and limits

The API listens on `http://127.0.0.1:3001` by default. Vite proxies `/api` during development; the built app serves UI and API from the same local origin. This is a single-user local prototype with **no authentication**. Do not expose it to a LAN or public host without a separately reviewed authentication, authorization, TLS, and deployment-hardening design. Keys remain in the server's local environment and are never returned.

JSON request bodies are limited to 300 KB. The global API limiter permits 100 requests per minute per process; lesson generation is limited to 12 requests per 15 minutes. Uploads accept at most 10 files per request, up to `MAX_UPLOAD_MB` (default 20 MiB) each. Allowed extensions/signatures are PDF, DOCX, PPTX, JPG/JPEG, and PNG. Do not add a client-facing route that returns API keys, absolute paths, or unbounded extracted text.

Supported output values are `pptx`, `animated-pptx`, `pdf`, `docx`, `mp4`, and `interactive-zip`.

## Health and configuration

### `GET /api/health`

Returns `200`:

```json
{ "ok": true, "service": "StudyStein local API", "time": "ISO-8601 timestamp" }
```

### `GET /api/status`

Returns `200` with readiness booleans only; never return a secret or filesystem path:

```json
{
  "providers": {
    "gemini": false,
    "groq": false,
    "openrouter": false,
    "youtube": false,
    "order": ["gemini", "groq", "openrouter"]
  },
  "limits": { "uploadMb": 20 },
  "local": { "database": true, "ocr": true, "mp4": true, "localOnly": true }
}
```

The booleans depend on local environment configuration. The values above are illustrative defaults, not a promise that a provider is configured.

## Materials

### `POST /api/materials/upload`

Content type: `multipart/form-data`. Append one or more files under the repeated `files` field. Optional text fields: `projectId` (UUID of an existing project) and `topic` (used to title an automatically created draft when no project ID is given).

Success: `201`:

```json
{
  "projectId": "uuid",
  "materials": [
    { "id": "uuid", "name": "chapter.pdf", "bytes": 12345, "text": "preview (up to 12,000 characters)", "characters": 1234, "pages": 8, "method": "pdf-text" }
  ]
}
```

The stored extraction is capped at 250,000 characters per material. Scanned PDFs are OCR-limited to the first 12 pages when applicable. Errors include `400` for no selected files, `404` for an unknown project, `413` for an over-limit file, and `422` when signature validation/extraction fails. Invalid uploads are removed from local upload storage.

### `DELETE /api/materials/:id`

Success: `200` `{ "ok": true }`. Returns `404` when the material does not exist. Stored files are removed only after their path is confirmed to remain within the configured upload directory.

## Lesson generation

### `POST /api/generate`

Content type: `application/json`. Request fields:

```json
{
  "projectId": "optional UUID",
  "topic": "optional, max 160 characters",
  "subject": "optional, max 100 characters",
  "grade": "optional, max 40 characters",
  "curriculum": "optional, max 100 characters",
  "prompt": "required, 3–2400 characters",
  "materialIds": ["optional UUIDs; max 10; defaults to []"],
  "pastedText": "optional, max 30,000 characters",
  "outputs": ["pptx", "pdf"]
}
```

At least one of `topic`, `materialIds`, or `pastedText` must contain input. At least one and no more than six output formats are required. Selected materials must exist and, when a project ID is supplied, belong to that project.

Success: `201`:

```json
{
  "project": { "id": "uuid", "title": "Lesson title", "grade": "9", "subject": "Science", "status": "ready", "updatedAt": "ISO-8601 timestamp" },
  "lesson": { "title": "...", "overview": "...", "keyConcepts": [], "slides": [], "scenes": [], "quiz": [], "sources": [] },
  "provider": "gemini",
  "materials": [{ "id": "uuid", "original_name": "chapter.pdf", "extraction_method": "pdf-text", "page_count": 8 }],
  "exports": [{ "id": "uuid", "fileName": "lesson.pptx", "format": "pptx", "status": "complete", "bytes": 12345, "downloadUrl": "/api/exports/uuid/download" }]
}
```

An individual export failure is represented in `exports` as `{ "format": "...", "status": "failed", "error": "..." }`; generation can still succeed when another selected export failed. Error statuses: `400` invalid request, missing input, or unavailable material; `403` if a selected material belongs to a different project; `404` if the requested project is missing; `503` if no AI provider is configured; `502` if all configured providers fail.

The validated lesson schema lives in `server/types.ts`: title and overview; key concepts; 3–24 slides with bullets; 2–12 scenes; quiz questions; and optional source references. Change that schema only with a coordinated compatibility review across AI prompting, persistence, UI editing, exports, and tests.

## Projects and edits

### `GET /api/projects`

Returns `200` `{ "projects": [...] }`, newest updated first, capped at 100. Each item contains ID, title, subject, grade, curriculum, status, and created/updated timestamps.

### `GET /api/projects/:id`

Returns `200` `{ "project": {..., "lesson": Lesson | null}, "materials": [...], "exports": [...] }`. Persisted row fields retain their current snake_case names (`created_at`, `updated_at`, `original_name`, etc.); the parsed lesson is exposed as `project.lesson`. Stored extracted text is included in the material records, so treat this route as private local data. Returns `404` for an unknown project.

### `PUT /api/projects/:id/lesson`

Request: `{ "lesson": Lesson }`, validated by `LessonSchema`. Success: `200` `{ "ok": true, "lesson": Lesson }`. Returns `404` for a missing project or `400` for an invalid lesson. Saving an edit does not retroactively rebuild earlier exports.

## Exports

### `POST /api/projects/:id/exports`

Request: `{ "formats": ["pptx", "pdf"] }` (1–6 supported formats). Success: `200` `{ "exports": [...] }`. Individual failures are represented as failed export records in that array. Returns `404` for a missing project, `409` if no generated lesson is saved, and `400` for invalid formats.

### `GET /api/exports`

Returns `200` `{ "exports": [...] }`, newest first and capped at 100. Export records include identifiers, project, format, filename, status, byte size, safe error, and timestamps. Do not expose absolute paths.

### `GET /api/exports/:id/download`

Returns a binary attachment only for a completed export. Content type is selected from the output format; cache is disabled and `X-Content-Type-Options: nosniff` is set. Returns `404` if the record/file is missing or incomplete; returns `403` if the resolved file path is outside the configured export directory.

## Tutor and YouTube

### `POST /api/tutor`

Request: `{ "projectId": "UUID", "question": "3–1000 characters" }`. Success: `200` with `{ "text": string, "provider": string, "groundedOn": string[], "mode": string }`. `groundedOn` contains uploaded material names. `mode` distinguishes answers based on uploaded materials from generated-lesson answers where general context may be used. Returns `400` for invalid input, `404` for an unknown project, `503` when no AI provider is configured, or `502` when configured providers fail.

### `GET /api/youtube?q=...`

Query must contain at least two characters. Success: `200` `{ "videos": [{ "id", "title", "channel", "description", "thumbnail", "url", "publishedAt" }], "source": "YouTube Data API v3" }`. Results are restricted to video items, SafeSearch strict, up to eight, and cached in memory for five minutes. Returns `400` for too-short input, `503` when `YOUTUBE_API_KEY` is absent, and `502` for upstream errors.

## Change protocol

If an interface change is necessary, update the API, this document, `client/src/App.tsx` callers, and tests in one reviewed PR. Preserve the current single-user loopback security boundary. Never place credentials in request URLs except where the official YouTube API requires a query key; never log provider request URLs or key-bearing payloads. The lead developer owns backend/API changes and reviews/merges all PRs.
