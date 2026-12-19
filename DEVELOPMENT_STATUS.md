# Development Status

## Current milestone

StudyStein has a first, bounded visual-learning implementation slice. The Student and Teacher workspaces now include AI 3D scene generation, AI selection among four deterministic simulation models, rendered multi-scene Canvas animations, and image OCR review for Problem Visualization. Existing fixed Anatomy models and physics simulations remain available.

The visual engine is **not a complete cross-subject scientific simulator or narrated film platform**. Generated 3D scenes are schematic and not verified scientific assets. Animation WebM is silent; browser speech is preview-only. Live AI, successful real-image OCR, Supabase production setup, and Vercel deployment were not verified.

## Persistence and production

Local project/material/export indexes are in process memory with local filesystem scratch paths; the `DATABASE_PATH` setting does not make those indexes durable. Vercel memory and `/tmp` are ephemeral. Only the quiz/recall evidence paths currently use Supabase persistence. Production private routes require Supabase Auth; review migrations and configure Auth/Storage before deployment.

## Latest verification

See [TEST_REPORT.md](TEST_REPORT.md) for exact commands and observed output. The current visual-engine implementation passed:

- TypeScript checks and production build.
- 64 unit tests across 8 files.
- 16 desktop/mobile Playwright tests, including 3D fixture interactions, simulation configuration, OCR text review, and full-sequence WebM download.
- `npm audit --audit-level=low` with 0 vulnerabilities.

Vite reports the VoiceStudio chunk at 661.59 kB minified, above its 500 kB advisory threshold. AI/OCR responses in browser tests were fixtures; no live provider calls were made.

## Reports and guides

- [STUDYSTEIN_VISUAL_ENGINE_REPORT.md](STUDYSTEIN_VISUAL_ENGINE_REPORT.md) — implemented features, limitations, and prioritized remaining work.
- [ENVIRONMENT_SETUP.md](ENVIRONMENT_SETUP.md) — environment variables and service prerequisites.
- [DEPLOYMENT_GUIDE.md](DEPLOYMENT_GUIDE.md) — local and Vercel deployment requirements.
- [STUDYSTEIN_AUDIT_REPORT.md](STUDYSTEIN_AUDIT_REPORT.md) — repository audit findings.
