# Render Free Demo Runbook

`render.yaml` defines a **$0 Render Free web-service demo**. It is not a durable or production deployment. The application currently uses SQLite plus local upload/export files, while Render Free has an ephemeral filesystem and no persistent disks.

## Important: demo data is disposable

Render documents that Free web services spin down after 15 minutes without inbound traffic and lose local filesystem changes whenever they spin down, restart, or redeploy. This means the SQLite database, uploaded materials, and generated exports can disappear without warning. The service may take about a minute to wake. Do not upload private/student records or rely on this demo to retain work. Render's own Free Postgres is not a durable workaround: it expires after 30 days. Keep important work on the local app and download exports promptly.

Official limits: <https://render.com/docs/free>

## Deploy the free demo

1. Push the branch containing `render.yaml` to the private GitHub repository.
2. In Render, create a Blueprint instance and connect the repository and branch. Review that the service plan is **Free** and that no disk or paid resource is included before applying.
3. Set a unique `APP_ACCESS_PASSWORD` (at least 16 characters) in Render's secret prompt. Do not put it in Git or chat. The default username is `teacher`; production UI/API routes require HTTP Basic Auth. `/api/health` is intentionally unauthenticated and returns health/time only.
4. AI/YouTube keys are optional. Add `GEMINI_API_KEY`, `GROQ_API_KEY`, `OPENROUTER_API_KEY`, and/or `YOUTUBE_API_KEY` as secrets only if available. Without them, the related features return configuration errors.
5. After a successful deploy, check `/api/health`, authenticate to the UI, and smoke-test only disposable content and small exports.

The Blueprint uses `/tmp/studystein` for SQLite, uploads, and exports. These paths are intentionally ephemeral. The app binds to Render's `PORT` on `0.0.0.0`; `.node-version` pins Node 24.24.0.

## Scope and remaining work

This is a single-user private preview protected by shared Basic Auth, not multi-user authentication or a production security model. File uploads, exports, OCR, and FFmpeg workloads have not been load-tested on Render Free. A durable $0 deployment is not currently solved: it requires migrating SQLite and local files to suitable external storage and validating each provider's free-tier limits. No Render account/service has been created and no deployment has been performed from this repository-preparation task.
