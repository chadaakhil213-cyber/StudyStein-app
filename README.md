# StudyStein

**Make Knowledge Come Alive.** StudyStein is a full-stack educational content studio and interactive learning platform featuring dedicated **Teacher**, **Student**, and **Admin** workspaces, backed by Express/TypeScript APIs, optional Supabase PostgreSQL/Auth/Storage, and multi-provider AI orchestration prepared for Vercel deployment and local Node development.

## Workspaces

### Teacher Workspace
- **Lesson & PPT Studio**: Create structured lessons from topic, uploaded materials (PDF, DOCX, PPTX, JPG/PNG OCR), or pasted text; edit slides/overview inline; ask the grounded tutor; and export real **Editable PPTX**, **Animated PPTX** (native Open XML entrance/transition tags), **PDF**, **DOCX**, **MP4** (local Node only), and **Interactive HTML ZIP**. On Vercel, use browser WebM export or the Interactive HTML ZIP instead of MP4.
- **Teacher Quiz & Assessment Creator**: Configure difficulty (`Easy`, `Moderate`, `Difficult`, `Mixed`), question count (default `10`, editable `1–30`), and question types (`MCQ`, `Assertion-Reason`, `Conceptual`, `Application`, `Short Answer`) with full answer keys, marking points, PDF/DOCX export, and optional Resend email sharing.
- **AI Voice Studio**: Adapts dynamically to connected capabilities — ElevenLabs (accent/voice selection, stability, expressiveness, speed, MP3 download) when configured, or browser Web Speech API controls + `[pause Xs]` parsing when offline.
- **Diagrams & Visuals**: Generates cleanly labelled educational SVG diagrams (SVG + PNG downloads).
- **Explainer Animations, 3D Anatomy (Three.js), & Physics Sim Lab**: Classroom-ready visual studios.

### Student Workspace
- **Study Modes & Section Scope**: Supports **First-time learning** vs **Exam revision**, and **Entire lesson** vs **Specific section(s)** extracted automatically from uploaded textbook headings.
- **Smart & Sequential Series Notes**: Structured summaries, definitions, worked examples, comparison tables, sequential series notes with continuity bridges, and PDF/DOCX export.
- **Interactive Mind Map Studio**: Zoomable, pannable, collapsible SVG hierarchy tree with node inspector and SVG/PNG/HTML export.
- **Educational Animations Studio**: AI-generated scene plans rendered with a generic sequence canvas, live subtitles, optional narration, and WebM recording export. Generation requires a configured AI provider; there is no demo-content fallback.
- **3D Anatomy & Physics Studios**: Interactive prototype studios. Anatomy models and physics scenarios currently use fixed specifications/presets, not topic-generated AI specifications. The planned cross-subject 3D Explorer and Simulation Lab architecture is documented in [STUDYSTEIN_VISUAL_LEARNING_ARCHITECTURE.md](STUDYSTEIN_VISUAL_LEARNING_ARCHITECTURE.md); it is not implemented yet.
- **Video & Research Discovery**: Official YouTube Data API v3 search and OpenAlex scholarly papers search.
- **AI Call & Doubt Session**: Voice push-to-talk (Deepgram / Groq Whisper STT -> Tutor -> ElevenLabs/Browser TTS) with full text fallback.
- **Blurting Active Recall**: Evaluates student memory dumps for conceptual coverage, missing ideas, misconceptions, and revision targets.
- **Adaptive Student Knowledge Quiz & Progress Record**: Server-derived difficulty, server-authoritative grading, and recorded quiz/blurting evidence. Opening a page is not treated as mastery.
- **Problem Visualization Panel**: AI-validated givens, unknowns, relationships, a generic node diagram, ambiguity questions, and progressive hints without revealing a final answer by default.

### Admin Workspace
- Intentionally renders **"Not Configured Yet"** with no placeholder metrics or fake controls.

## Local Development

```bash
cp .env.example .env
# Populate needed server-side keys in .env
npm install
npm run dev
```

Open `http://127.0.0.1:3000`. The unified server builds and serves both the React SPA and `/api/*`.

## Verification Scripts

- `npm run lint` / `npm run typecheck`: TypeScript checks for both server and client.
- `npm test`: Runs Vitest backend, extraction, AI fallback, and export tests.
- `npm run test:download`: Runs compiled server export + HTTP PPTX archive validation.
- `npm run build:vercel`: Builds the static Vite client for Vercel (`dist/client`).
- `npm run test:e2e`: Runs Playwright desktop + mobile suites (`e2e/studio.spec.ts`, requires Chromium installed).

## Additional Guides

- `VERCEL_DEPLOYMENT.md` — Vercel serverless architecture, environment variables, and MP4 worker note.
- `ARCHITECTURE.md` — Current runtime, API, persistence, and visual studio boundaries.
- `STUDYSTEIN_VISUAL_LEARNING_ARCHITECTURE.md` — Proposed future architecture for broader AI-generated 3D and simulation experiences.
- `API_INTEGRATIONS.md` — Details for all 13 provider integrations and fallback behavior.
- `SECURITY.md` — Security boundaries, RLS policies, and secret-handling rules.
- `TEST_REPORT.md` — Exact observed build, unit, integration, and browser test status.
