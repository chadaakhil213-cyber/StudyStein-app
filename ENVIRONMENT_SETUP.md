# Environment setup

StudyStein reads server-side configuration from the process environment (and `.env` for local development). `.env.example` contains names and non-secret defaults only. Never add keys to `VITE_*` variables, source files, commits, browser storage, or logs.

## Required in production

Production private routes require Supabase Auth. Configure the Supabase project URL and keys on the server. Configure and review the SQL migrations and private Storage buckets separately; environment variables alone do not create them.

| Variable | Required? | Secret? | Source / purpose | Configure and restart |
|---|---|---|---|---|
| `SUPABASE_URL` | Yes for production auth | No, but server-side | Supabase project URL; Auth, profile lookup, database and Storage clients | Vercel Project Settings → Environment Variables, or server environment. Restart/redeploy. |
| `SUPABASE_ANON_KEY` | Yes for Supabase Auth | Treat as sensitive configuration; never put in `VITE_*` | Supabase API settings; validates user sessions and supports sign-in | Server environment. Restart/redeploy. |
| `SUPABASE_SERVICE_ROLE_KEY` | Yes for full production profile, persistence and private Storage operations | **Secret; server-only** | Supabase API settings; server admin client, bypasses RLS | Server environment only. Restart/redeploy. Never expose in client bundles. |

Locally, Supabase is optional and auth routes use the explicitly limited local development behavior. Do not deploy publicly without configuring Supabase Auth.

## Core runtime and local storage

| Variable | Required? | Secret? | Default / purpose | Configure and restart |
|---|---|---|---|---|
| `NODE_ENV` | Optional | No | `development`; production auth gates also check this value | Set in the process environment; restart. |
| `PORT` | Optional | No | `3000`; local Express listen port | Set before starting the server; restart. |
| `APP_ORIGIN` | Optional | No | Empty; restricts API CORS to the configured site plus localhost development origins | Set to the deployed app origin; restart/redeploy. |
| `DATABASE_PATH` | Optional | No | `./data/studystein.sqlite` path setting; current project/material/export indexes are in-memory, not durable SQLite | Local server only; restart. |
| `UPLOAD_DIR` | Optional | No | `./storage/uploads`; local scratch/upload path | Local server only; restart. |
| `EXPORT_DIR` | Optional | No | `./storage/exports`; local export path | Local server only; restart. |
| `MAX_UPLOAD_MB` | Optional | No | `20`; upload file-size limit | Set to a positive size appropriate for the host; restart/redeploy. |
| `OCR_LANG` | Optional | No | `eng`; Tesseract.js language for uploaded image and scanned-PDF OCR | Set to an installed Tesseract language code; restart. OCR may require language data on first use. |
| `TEACHER_SIGNUP_CODE` | Optional | **Secret** | Unset disables teacher self-registration | Set a long random code on the server; restart/redeploy. Never share it in source control. |

`VERCEL` is supplied by Vercel and must not be manually configured. Vercel filesystem paths are temporary; only quiz/recall evidence has Supabase persistence in the current code. Do not treat other records or `/tmp` files as durable.

## AI providers

All provider keys are optional individually. At least one configured provider is needed for AI generation, including the 3D Explorer, Simulation Lab, animation plans, quiz, notes, tutor, and problem visualization. The default order is `gemini,groq,openrouter,mistral,nvidia,huggingface,cohere`; `AI_PROVIDER_ORDER` can select/reorder providers. Provider readiness only reports that a key is present, not that a live request or free-tier quota was verified.

| Variable | Required? | Secret? | Service and feature |
|---|---|---|---|
| `AI_PROVIDER_ORDER` | Optional | No | Comma-separated fallback order for structured AI generation. |
| `GEMINI_API_KEY` | Optional provider key | **Secret** | Google AI Studio; Gemini structured generation. |
| `GEMINI_MODEL` | Optional | No | Gemini model override; code default is `gemini-4-hydrogen`. |
| `GROQ_API_KEY` | Optional provider key | **Secret** | Groq structured generation and Whisper speech-to-text fallback. |
| `GROQ_MODEL` | Optional | No | Groq model override; code default is `llama-3.3-70b-versatile`. |
| `OPENROUTER_API_KEY` | Optional provider key | **Secret** | OpenRouter fallback. |
| `OPENROUTER_MODEL` | Optional | No | OpenRouter model override; default `google/gemma-3-4b-it:free`. Configured OpenRouter model names must end in `:free`. |
| `OPENROUTER_APP_NAME` | Optional | No | OpenRouter attribution header; default `StudyStein`. |
| `OPENROUTER_SITE_URL` | Optional | No | OpenRouter attribution URL; the application supplies a default when empty. |
| `MISTRAL_API_KEY` | Optional provider key | **Secret** | Mistral structured generation. |
| `MISTRAL_MODEL` | Optional | No | Mistral model override; code default is `mistral-small-latest`. |
| `NVIDIA_API_KEY` | Optional provider key | **Secret** | NVIDIA NIM structured generation. |
| `NVIDIA_MODEL` | Optional | No | NVIDIA model override; code default is `meta/llama-3.3-70b-instruct`. |
| `HF_TOKEN` / `HUGGINGFACE_API_KEY` | Optional; either accepted | **Secret** | Hugging Face Inference Router fallback. |
| `HUGGINGFACE_MODEL` | Optional | No | Hugging Face model override; code default is `Qwen/Qwen2.5-72B-Instruct`. |
| `COHERE_API_KEY` | Optional provider key | **Secret** | Cohere chat fallback and long-source relevance ranking. |
| `COHERE_CHAT_MODEL` | Optional | No | Cohere chat model override; code default is `command-a-03-2025`. |
| `COHERE_RERANK_MODEL` | Optional | No | Cohere reranking model; code default is `rerank-v3.5`. |

Configure selected keys in Vercel Project Settings → Environment Variables or the local `.env`, then restart the server/redeploy. Check Settings or `/api/status` for configuration presence; this is not a live connectivity test.

## Optional integrations

| Variable | Required? | Secret? | Service and feature |
|---|---|---|---|
| `YOUTUBE_API_KEY` | Optional | **Secret** | Google Cloud YouTube Data API v3 for video discovery; enable the API and observe its quota. |
| `OPENALEX_MAILTO` | Optional | No | Contact address for OpenAlex polite-pool requests. |
| `OPENALEX_API_KEY` | Optional | **Secret** | OpenAlex authenticated requests; public search can run without it. |
| `DEEPGRAM_API_KEY` | Optional | **Secret** | Deepgram speech transcription for AI Call; Groq STT may be used if configured. |
| `ELEVENLABS_API_KEY` | Optional | **Secret** | ElevenLabs speech synthesis. |
| `ELEVENLABS_MODEL` | Optional | No | TTS model override; code default is `eleven_multilingual_v2`. |
| `ELEVENLABS_VOICE_ID` | Optional | No | Default TTS voice identifier. |
| `RESEND_API_KEY` | Optional | **Secret** | Resend transactional email; only needed for email sharing. |
| `RESEND_FROM_EMAIL` | Optional | No | Verified sender address; code uses Resend's onboarding sender when unset. |
| `SENTRY_DSN` | Optional | **Secret configuration** | Server-side error monitoring. Only a generic error envelope is sent; no raw exception message is included. |

Browser Web Speech API provides optional preview speech without a cloud voice variable. The animation WebM export is currently silent. `ffmpeg-static` is bundled for supported local Node exports; there is no media-rendering or asset-service API key, and MP4 is unavailable in Vercel serverless functions.

## Separate service prerequisites

- Review and apply `supabase/migrations/001_initial_schema.sql` through `004_profiles_rls_role_guard.sql` in order in the intended Supabase project. Migration `004` is newly added and requires review; do not assume any migration has been applied.
- Migration `001` creates private `studystein-uploads` and `studystein-exports` buckets. Confirm both buckets and policies exist after applying it.
- Configure Supabase Auth sign-in providers, email confirmation, and allowed redirect URLs in Supabase Auth settings. These are service settings, not environment variables.
- Enable YouTube Data API v3 for the Google Cloud project before setting its key.
- No live AI, speech, email, or Sentry connection was verified during this implementation because credentials were unavailable.
