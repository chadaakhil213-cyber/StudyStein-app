# StudyStein Windows Setup

## 1. Install project dependencies

Install a supported Node.js version (20 or newer), open PowerShell, and enter the StudyStein folder. Use the project's npm manifest and lockfile; the bundled video-renderer package supplies the FFmpeg executable without requiring a separate system-wide FFmpeg install.

```powershell
Copy-Item .env.example .env
npm.cmd install
```

## 2. Configure services privately

Edit `.env` in the project directory on this computer. Fill in only the integrations you want to use. The server reads these keys; `/api/status` returns only whether a key is configured, never its value. `GEMINI_API_KEY`, `GROQ_API_KEY`, and `OPENROUTER_API_KEY` are tried in the configured order. YouTube video discovery requires `YOUTUBE_API_KEY` and the YouTube Data API v3 enabled for that Google Cloud project.

```powershell
notepad .env
```

Keep the actual `.env` local; it is ignored by Git. Never put API keys in browser code, screenshots, chat, test fixtures, or a public repository.

## 3. Run and verify

```powershell
npm.cmd run dev
```

Open <http://127.0.0.1:5173>. The API listens on `127.0.0.1:3001`. Use **Settings** to see provider readiness. When a provider key is absent, AI creation, tutoring, or YouTube search returns a configuration error, not generated placeholder content.

```powershell
npm.cmd run typecheck
npm.cmd test
npm.cmd run test:e2e
npm.cmd run build
npm.cmd run test:download
```

The first Playwright run needs its Chromium browser binary: `npm.cmd exec -- playwright install chromium`. `npm.cmd run test:e2e` starts its own local dev servers unless one is already available. `npm.cmd start` serves the built app and API on the configured loopback port. Stop a running development session with Ctrl+C.

## 4. Files

SQLite: `data/studystein.sqlite`

Uploads: `storage/uploads/`

Exports: `storage/exports/`
Temporary render frames: `storage/tmp/` (deleted after each completed/failed MP4 render).

These directories are excluded from Git. To remove a project or its files, use ordinary operating-system backup/recovery tools; this initial milestone does not yet implement a UI delete action.
