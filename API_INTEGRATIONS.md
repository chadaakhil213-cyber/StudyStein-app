# API & Provider Integrations

All external APIs are orchestrated server-side in `server/ai.ts`, `server/providers.ts`, `server/supabase.ts`, and `server/sentry.ts`.

Structured AI generation retries once when returned JSON fails parsing or its Zod schema, sending concise validation feedback. It then falls back to the next configured provider; the UI must surface failure rather than substitute sample content.

Gemini uses the `@google/genai` Interactions API with JSON MIME mode for structured outputs and a 55-second SDK HTTP timeout. OpenAI-compatible requests use a 55-second abort timeout, JSON response mode for structured output (except Hugging Face), and response parsing followed by Zod validation.

`POST /api/student/problem-visualization` returns a validated problem breakdown and generic diagram data. It treats the submitted problem as authoritative, flags ambiguity, and supplies progressive hints rather than a solved answer.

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
| **Deepgram** | `DEEPGRAM_API_KEY` | Primary speech-to-text (`/v1/listen?model=nova-2`) for Student AI Call recordings. |
| **ElevenLabs** | `ELEVENLABS_API_KEY`, `ELEVENLABS_VOICE_ID` | Cloud TTS (`/v1/text-to-speech/:id`) with stability/style/speed + MP3 export; falls back cleanly to browser Web Speech capabilities when unset. |
| **Resend** | `RESEND_API_KEY`, `RESEND_FROM_EMAIL` | Transactional email sharing (`POST /api/share/email`) for Teacher assessments & notes. |
| **Sentry** | `SENTRY_DSN` | Secret-scrubbed server error envelope reporting (`server/sentry.ts`). |
| **Supabase** | `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` | JWT Auth + RBAC profiles and private Storage helpers. Student quiz/Blurting evidence persistence is implemented against PostgreSQL tables in migrations 001–003; broader project/material/export persistence remains incomplete. |
