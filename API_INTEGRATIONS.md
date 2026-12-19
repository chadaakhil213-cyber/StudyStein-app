# API & Provider Integrations

All external APIs are orchestrated server-side in `server/ai.ts`, `server/providers.ts`, `server/supabase.ts`, and `server/sentry.ts`.

Structured AI generation retries once when returned JSON fails parsing or its Zod schema, sending concise validation feedback. It then falls back to the next configured provider; the UI must surface failure rather than substitute sample content.

Gemini uses the `@google/genai` Interactions API with JSON MIME mode for structured outputs and a 55-second SDK HTTP timeout. OpenAI-compatible requests use a 55-second abort timeout, JSON response mode for structured output (except Hugging Face), and response parsing followed by Zod validation.

`POST /api/student/problem-visualization` returns a validated problem breakdown and generic diagram data. It treats the submitted problem as authoritative, flags ambiguity, and supplies progressive hints rather than a solved answer. `POST /api/problem/ocr` accepts a temporary PNG/JPEG upload, checks its signature, extracts text with the existing Tesseract.js path, and removes the upload; the UI asks the student to review OCR text before submitting it.

`POST /api/visualizations/3d/spec` and `POST /api/simulations/spec` are authenticated, rate-limited structured-generation routes. The 3D route validates strict object, camera, scale, color, and relationship allowlists; the client renders generic schematic primitives only. The simulation route returns only one of four supported deterministic engines (pendulum, projectile, wave, or orbit) or an unsupported-topic explanation. AI responses do not supply executable formulas or code. Neither endpoint has been verified against a live provider in this environment.

`POST /api/animation/plan` returns a validated multi-scene animation plan with allow-listed Canvas primitives and motions. The client can export a browser-rendered, silent full-sequence WebM; browser speech is preview-only and is not embedded in the exported video.

| Provider | Env Variable(s) | Purpose & Implementation |
|---|---|---|
| **Google Gemini** | `GEMINI_API_KEY`, `GEMINI_MODEL` | Primary structured generator via `@google/genai` `ai.interactions.create` (default `gemini-4-hydrogen`). |
| **Groq** | `GROQ_API_KEY`, `GROQ_MODEL` | Low-latency Llama 3.3 fallback for lessons/notes/quizzes + Whisper `whisper-large-v3-turbo` STT fallback. |
| **OpenRouter** | `OPENROUTER_API_KEY`, `OPENROUTER_MODEL` | Multi-model OpenAI-compatible fallback (`HTTP-Referer` & `X-Title` headers); configured model must end with `:free`. |
| **Mistral AI** | `MISTRAL_API_KEY`, `MISTRAL_MODEL` | Open-weights European LLM fallback (`api.mistral.ai/v1`). |
| **NVIDIA NIM** | `NVIDIA_API_KEY`, `NVIDIA_MODEL` | Accelerated NIM chat completion fallback (`integrate.api.nvidia.com/v1`). |
| **Hugging Face** | `HF_TOKEN` or `HUGGINGFACE_API_KEY`, `HUGGINGFACE_MODEL` | Router inference fallback (`router.huggingface.co/v1`). |
| **Cohere** | `COHERE_API_KEY`, `COHERE_CHAT_MODEL`, `COHERE_RERANK_MODEL` | `/v2/chat` LLM fallback + `/v2/rerank` chunk relevance ranking for long textbooks (`rerankContext`). |
| **YouTube Data API v3** | `YOUTUBE_API_KEY` | Official YouTube search (`safeSearch=strict`) + `videos.list` duration enrichment; returns HTTP 503 if unset. |
| **OpenAlex** | *(none required; optional `OPENALEX_API_KEY` / `OPENALEX_MAILTO`)* | Academic paper search (`api.openalex.org/works`) with inverted abstract reconstruction and citation counts. |
| **Deepgram** | `DEEPGRAM_API_KEY` | Primary speech-to-text (`/v1/listen?model=nova-2`) for Student AI Call recordings; Groq Whisper is tried after request, timeout, HTTP, or empty-transcript failures when configured. Audio filenames are replaced with a generic name before provider upload. |
| **ElevenLabs** | `ELEVENLABS_API_KEY`, `ELEVENLABS_MODEL`, `ELEVENLABS_VOICE_ID` | Cloud TTS (`/v1/text-to-speech/:id`) with stability/style/speed + MP3 export; capability checks fall back to browser speech unless the configured voice service responds successfully. Empty audio responses are rejected. |
| **Resend** | `RESEND_API_KEY`, `RESEND_FROM_EMAIL` | Transactional email sharing (`POST /api/share/email`) for Teacher assessments & notes. HTTP success must include a message ID; upstream response bodies are not returned to callers. |
| **Sentry** | `SENTRY_DSN` | Server error envelope reporting (`server/sentry.ts`) sends route/provider tags and a generic failure message only; raw exception text is omitted to avoid forwarding personal data or secrets. |
| **Supabase** | `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` | JWT Auth + RBAC profiles and private Storage helpers. Quiz/Blurting evidence uses PostgreSQL persistence; broader project/material/export persistence remains incomplete. Migrations 001–004 must be reviewed and applied separately. |

Provider readiness in `/api/status` indicates configured credentials, not a successful live request or free-tier entitlement. The application does not currently meter provider usage/costs, and uploaded/pasted study content is sent to the selected AI provider for the requested task. Filenames are not sent as source labels, but there is no general person-name scrubber for names embedded in the content itself. No live integration is considered verified until tested with the corresponding secured environment credentials.
