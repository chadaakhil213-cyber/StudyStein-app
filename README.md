# StudyStein

**Make Knowledge Come Alive.** StudyStein is a local-first educational content studio for teachers of Grades 7–12. This is the Windows React + TypeScript + Express + SQLite application, not a mockup.

## Current milestone

The local workspace supports topic-only, uploaded-material-only, topic-plus-material, and pasted-text workflows; lesson preview/editing; project and export lists; and a grounded tutor interface. The server includes Gemini/Groq/OpenRouter adapters with fallback and structured-output validation, plus official YouTube Data API v3 search. Real export pipelines cover editable PPTX, native-animation PPTX, PDF, DOCX, scene-rendered MP4, and a self-contained interactive HTML ZIP. Export files are validated before a download link is offered. API keys are read by the local server only.

AI generation, tutoring, and YouTube search require provider keys configured on this device. Until then, the API returns an explicit configuration error instead of placeholder content. No live provider keys were available during the verified test run. See `DEVELOPMENT_STATUS.md` for exact test results and unfinished features.

## Windows setup

Requirements: Node.js 20+ (this workspace was validated with Node 24), npm, and a modern browser. FFmpeg is bundled as a project dependency for the short-film pipeline.

```powershell
cd C:\Users\akcha\OneDrive\Attachments\Desktop\StudyStein
Copy-Item .env.example .env
# Edit .env locally; never paste API keys into chat or commit .env.
npm.cmd install
npm.cmd run dev
```

Open <http://127.0.0.1:5173>. The Express API listens on `127.0.0.1:3001`; the Vite server proxies `/api`. `npm.cmd run build` creates the client and server outputs, and `npm.cmd start` runs the built local app. The scripts `npm.cmd test` (Vitest), `npm.cmd run test:e2e` (Playwright), `npm.cmd run test:download` (production HTTP download), and `npm.cmd run typecheck` are separate. The first E2E run may need `npm.cmd exec -- playwright install chromium`.

## Data and privacy

Projects are stored in `data/studystein.sqlite`; uploaded documents and generated files are stored under `storage/`. These paths, `node_modules`, build output, and browser test artifacts are ignored by Git. The app binds to loopback, caps uploads at 20 MB per file by default, verifies file signatures, uses generated storage names, rate-limits APIs, applies security headers, and serves downloads by opaque export ID. Local mode is single-user and has no authentication or multi-user access controls.

The optional PWA caches only the local interface shell. API responses, uploads, and exports are excluded from service-worker caching. Do not expose the development server on a public interface without adding authentication, TLS, and deployment hardening.

## Exports

- **PPTX:** editable slide text and structured lesson content with generated vector diagrams.
- **Animated PPTX:** native Open XML fade entrance effects and transitions. Playback in Microsoft PowerPoint or LibreOffice remains to be verified.
- **PDF/DOCX:** downloadable handouts.
- **MP4:** a genuinely rendered and FFmpeg-validated, caption-led film built from lesson scenes; narration audio is not included in this milestone.
- **Interactive ZIP:** self-contained HTML, lesson data, scene navigation, a knowledge check, and optional browser speech synthesis; it does not embed an MP4.

PDF, DOCX, and PPTX files are extracted locally. Image OCR and scanned-PDF OCR use Tesseract.js; English recognition data may download on first use. Scanned-PDF processing is limited to the first 12 pages when text extraction is unavailable.

## Documentation

- `SETUP_GUIDE.md` — Windows installation and runbook.
- `API_CONFIGURATION.md` — providers and server-side keys.
- `ARCHITECTURE.md` — modules, data, and local security boundaries.
- `SECURITY.md` — threat model and handling rules.
- `DEVELOPMENT_STATUS.md` — implemented, tested, and unfinished work.
- `docs/skill-review.md` — selective VoltAgent skill-source review and Manus compatibility decisions.
