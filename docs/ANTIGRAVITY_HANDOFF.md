# StudyStein — Antigravity Collaboration Handoff

This document is the standalone orientation for Google Antigravity. Do not assume access to Manus chat history. Read this first, then the linked architecture, API, ownership, security, and status documents before editing code.

## Mission and product concept

StudyStein is a local-first AI educational content studio for teachers serving Grades 7–12, initially with Indian CBSE and State Board support. Its intended workflow is: enter a topic, upload teaching material, or provide both; add one natural-language prompt; generate a lesson; preview/edit it; and export useful teaching materials. The product concept includes editable and animated presentations, educational films, interactive lessons/visualizations, a lesson-grounded tutor, and official educational-video discovery. The broader vision includes visual animation, anatomy/3D explainers, mind maps, and concept diagrams; those advanced capabilities are **not all implemented** and must not be presented as complete.

## Current baseline and repository

- Repository: `https://github.com/chadaakhil213-cyber/StudyStein-app` (private).
- Default integration branch: `main`.
- Verified baseline commit: `4dc6646a3425614715f1f81554b566da05ca2f9e` (`Document verified initial GitHub push`).
- Lead developer branch for this coordination/documentation milestone: `manus/lead-dev-handoff`, created from the verified baseline. It is intentionally separate from `main`.
- At baseline inspection, the working tree was clean and only `origin/main` was visible as a remote branch. This does **not** prove there is no open GitHub PR; check the PR list before an integration.
- Architecture: React 19 + TypeScript + Vite client, Express 4 + TypeScript API, SQLite local database, PptxGenJS/Open XML exports, PDFKit/JSZip, PDF/DOCX/PPTX extraction, Tesseract.js OCR, Sharp + bundled FFmpeg for rendered MP4. The API binds to `127.0.0.1` only by default.

## Ownership and no-touch boundary

Manus is lead and owns architecture, `server/**`, data model, API/provider adapters, extraction/OCR, lesson schemas/generation, PowerPoint, PDF/DOCX/ZIP/MP4 export pipelines, and integration/release decisions. Antigravity is the UI collaborator and may work in `client/**` and `public/**` on its own branch while respecting the existing API contract. E2E test additions are welcome on that branch; do not delete or weaken existing tests.

**Do not directly modify** any `server/**` file; `package.json`, `package-lock.json`, root TS/Vite/Playwright configuration, `.gitignore`, or `index.html`; or the lead-owned architecture/API/status/security/ownership documents listed in `docs/DIRECTORY_OWNERSHIP.md`. Request a contract/config change in the PR before implementing a workaround. Never inspect, copy, stage, or commit `.env`, `.manus/`, `data/`, `storage/`, `node_modules/`, `dist/`, or test outputs. `.env.example` must remain secret-free.

## API and design contracts

- API routes and request/response shapes: `docs/API_CONTRACTS.md`.
- System modules, data model, privacy boundary: `ARCHITECTURE.md`.
- Directory owners, exact no-edit files, secrets/data policy, and PR process: `docs/DIRECTORY_OWNERSHIP.md`.
- Provider setup without sharing secrets: `API_CONFIGURATION.md` and `SECURITY.md`.
- Product style: independent premium educational SaaS; navy `#172554`, electric blue `#60A5FA`, indigo `#A5B4FC`, gold `#FBBF24`, white; responsive, accessible, restrained, useful rather than generic chatbot UI.

Do not change an API call's field names or response assumptions casually. Ask the lead to update the contract and review it alongside the client caller and tests. This local single-user prototype has no authentication: never deploy it to a public interface or LAN as-is.

## Development setup and gates

On Windows, Node.js 20+ and npm are required. From the repository root:

```powershell
npm.cmd install
npm.cmd run dev
```

Vite serves `http://127.0.0.1:5173` and proxies the API at `http://127.0.0.1:3001`. Before opening a PR, run:

```powershell
npm.cmd run typecheck
npm.cmd test
npm.cmd run test:e2e
npm.cmd run build
npm.cmd audit
```

For changes to generated download routes, additionally run `npm.cmd run test:download`. First-time Playwright setup may need `npm.cmd exec -- playwright install chromium`. Do not put provider secrets in chat or commits; no live AI/YouTube provider calls were verified at the baseline because credentials were not configured. Missing provider keys must remain an explicit error, never be replaced by fake generated content.

The production download smoke harness creates a temporary local project and PPTX, verifies the HTTP download payload, cleans up its fixture, and starts/stops the built API itself if no healthy loopback server is already running. It only permits an HTTP loopback target.

## Verified baseline and known limits

The baseline had passed typecheck, production build, 22 unit tests across 6 files, 4 desktop/mobile Chromium E2E checks, the production PPTX HTTP download test, and an npm audit reporting zero vulnerabilities. On this handoff branch, those gates were rerun: typecheck, all 22 tests, build, all 4 E2E checks, self-starting download smoke (105,142-byte PPTX), and the zero-vulnerability audit passed. UI/API smoke checks passed. The built exports include editable PPTX, structurally native-animation PPTX, PDF, DOCX, caption-led scene MP4, and interactive HTML ZIP. MP4 decodes with bundled FFmpeg validation.

Unverified/unfinished: live AI/tutor/YouTube calls; image/scanned-PDF OCR fixtures; animation playback in Microsoft Office/LibreOffice; narration audio; full interactive Animation Studio; authentication/multi-user hardening; and several project/export lifecycle actions. Consult `DEVELOPMENT_STATUS.md` for the authoritative status and do not describe these items as complete.

## GitHub collaboration procedure

1. Fetch and inspect `main` and open PRs before beginning or integrating work. Never assume Antigravity has the chat context or that a branch is safe to overwrite.
2. Antigravity creates a separate branch, for example `antigravity/ui-lesson-preview`, from the current `origin/main`; it must not commit directly to `main` or the Manus branch.
3. Push its branch and open a PR to `main`. The PR explains scope, files changed, tests, screenshots (sanitized), risks, and requested API/config changes.
4. Manus reviews the complete PR diff and runs the affected tests. Do not merge until the lead approves. Preserve conflicting/unknown work and resolve it explicitly; never use force push or destructive reset as a shortcut.
5. The lead records completed milestones in GitHub commits/PRs and updates `DEVELOPMENT_STATUS.md` after verification.
