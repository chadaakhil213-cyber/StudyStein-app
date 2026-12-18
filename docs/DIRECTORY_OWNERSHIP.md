# Directory Ownership and Protected Files

**Applies to:** Manus lead developer and Google Antigravity collaborating through GitHub.

**Base:** `main` at `4dc6646a3425614715f1f81554b566da05ca2f9e`.

**Rule:** Ownership reduces conflicts; it does not grant permission to bypass review. Keep one tested integration on `main` and use pull requests.

## Owners

| Path | Primary owner | Boundary |
|---|---|---|
| `server/**` | Manus lead developer | Backend routes, DB, provider adapters, extraction/OCR, lesson schemas/generation, PPTX and other exporters, FFmpeg/video work, API tests. Antigravity must not edit. |
| `client/**`, `public/**` | Antigravity/UI collaborator | Frontend components, styling, browser shell/PWA assets. Must preserve server API contracts, avoid secrets, and provide tested PRs. |
| `docs/API_CONTRACTS.md`, `docs/DIRECTORY_OWNERSHIP.md`, `docs/ANTIGRAVITY_HANDOFF.md` | Manus lead developer | Interface contract and collaboration rules. Other agents may suggest changes in a PR, not directly rewrite them. |
| `ARCHITECTURE.md`, `DEVELOPMENT_STATUS.md`, `API_CONFIGURATION.md`, `SECURITY.md`, `SETUP_GUIDE.md` | Manus lead developer | System-wide technical/security/status documents; propose edits for review. |
| `docs/skill-review.md`, `docs/asset-sources.md` | Manus lead developer | Provenance/compatibility records; do not overwrite or remove without a specific documented reason and review. |
| `e2e/**`, `playwright.config.ts` | Shared; lead integrates | UI collaborator can add tests for its changes on its branch. Do not weaken or delete existing checks to make a PR pass. Coordinate configuration changes. |
| `package.json`, `package-lock.json`, `vite.config.ts`, `tsconfig*.json`, `index.html`, `.gitignore` | Lead-controlled shared infrastructure | Do not modify in parallel or add dependencies/config changes without requesting review. A dependency change must update lockfile and include security/test rationale. |
| `scripts/**` | Manus lead developer | Build/test/export smoke scripts are trusted project automation; do not replace or bypass without review. |
| `.env.example` | Manus lead developer | May contain configuration names and empty values only. Never add credentials. |

## No-touch local data and secrets

No collaborator may read, copy, modify, delete, commit, or upload runtime user data or credentials. This includes `.env` and `.env.*` other than the reviewed key-free `.env.example`; `data/`; `storage/uploads/`; `storage/exports/`; `storage/tmp/`; `.manus/`; `node_modules/`; `dist/`; and browser test output. These are local/generated or potentially private. Do not stage them even if ignore rules change. Do not place student information, teacher source documents, keys, tokens, or private generated lessons in PRs, issues, commit messages, logs, or screenshots.

## Explicit files other agents must not modify directly

Without a prior written agreement from the lead developer, Antigravity must not modify:

- **Every file under `server/`**, including `server/index.ts`, `server/db.ts`, `server/types.ts`, `server/ai.ts`, `server/extract.ts`, `server/exports.ts`, and their tests.
- `package.json`, `package-lock.json`, `vite.config.ts`, `tsconfig.json`, `tsconfig.client.json`, `tsconfig.server.json`, `playwright.config.ts`, `.gitignore`, or `index.html`.
- `ARCHITECTURE.md`, `API_CONFIGURATION.md`, `SECURITY.md`, `SETUP_GUIDE.md`, `DEVELOPMENT_STATUS.md`, `docs/API_CONTRACTS.md`, `docs/DIRECTORY_OWNERSHIP.md`, `docs/ANTIGRAVITY_HANDOFF.md`, `docs/skill-review.md`, or `docs/asset-sources.md`.
- Any `.env*` other than proposing safe, empty variable names for lead review, and any local/runtime/generated data paths listed above.

If frontend work requires a server, schema, dependency, PWA-shell, deployment, or contract change, first describe the need in the PR or GitHub issue. The lead developer will make or approve the shared change; do not work around it by duplicating backend logic in the browser.

## Branch, PR, and integration rules

- Never commit directly to `main`. Work on a clearly named branch, such as `antigravity/ui-<short-topic>`.
- Keep commits narrow and attributable. Include a summary, tests run, screenshots only if sanitized, known limitations, and any contract/config changes in the PR.
- Do not force-push shared branches, reset another agent's branch, discard uncommitted work, or rebase over unknown commits. Fetch and inspect before integrating.
- The Manus lead reviews the complete diff for ownership, API compatibility, secrets/private data, dependency/supply-chain changes, accessibility, and test quality; then runs the relevant tests and merges only after approval.
- No incoming Antigravity branch or PR was confirmed when this handoff snapshot was prepared. A fetched branch list is not a substitute for checking the GitHub PR list before an actual merge.
