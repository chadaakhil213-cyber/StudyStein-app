# API & Provider Integrations

All external APIs are orchestrated server-side in `server/ai.ts`, `server/providers.ts`, `server/supabase.ts`, and `server/sentry.ts`.

Structured AI generation retries once when returned JSON fails parsing or its Zod schema, sending concise validation feedback. It then falls back to the next configured provider; the UI must surface failure rather than substitute sample content.

Gemini uses the `@google/genai` Interactions API with JSON MIME mode for structured outputs and a 55-second SDK HTTP timeout. OpenAI-compatible requests use a 55-second abort timeout, JSON response mode for structured output (except Hugging Face), and response parsing followed by Zod validation.

`POST /api/student/problem-visualization` returns a validated problem breakdown and generic diagram data. It treats the submitted problem as authoritative, flags ambiguity, and supplies progressive hints rather than a solved answer.

## Contextual orchestration

`POST /api/orchestrate` accepts a session UUID, the latest natural-language request, active study context, and source text for that request. It returns a Zod-validated intent, asks for clarification when confidence/context is insufficient, and dispatches supported requests into existing server workflows. `GET /api/orchestrate/capabilities` exposes configured provider readiness only; it does not live-verify provider model access.

Routing preferences are capability-specific: Groq is tried first for intent parsing, Smart Notes, student quizzes, and tutor text; Gemini is tried first for problem visualisation, diagrams, and animation plans. Remaining configured providers follow `AI_PROVIDER_ORDER`. PPTX uses the existing lesson generator and editable `pptxgenjs` exporter. The actual provider used is returned with completed output; no generated sample is substituted when providers fail.

Session state retains a bounded summary and up to eight recent turns/questions plus output references. Signed-in projects, materials, exports, and orchestration sessions use Supabase repositories and RLS when configured. Apply migrations 001–005 before production use and verify table/bucket compatibility. Uploaded source text is only sent with the current request, not persisted as session memory. Local unauthenticated sessions remain process-local.

Physics simulations call `POST /api/simulation/spec`; only five model IDs are accepted and their numerical behavior is computed by reviewed client-side equations. Gemini is preferred, with configured text providers as fallback. `POST /api/explorer/spec` produces bounded component data for allow-listed Three.js primitives; no model-written JavaScript, SVG, or HTML is executed. Product breakdowns are illustrative unless grounded in supplied source material. AI Call remains turn-based (not real-time streaming); local MP4 remains a silent scene render and is unavailable on Vercel. Provider keys/models are configuration inputs only; no live provider call was made as part of this change.

| Provider | Env Variable(s) | Purpose & Implementation |
|---|---|---|
| **Google Gemini** | `GEMINI_API_KEY`, `GEMINI_MODEL` | Structured generation and visual-reasoning-first routes via `@google/genai` `ai.interactions.create` (configured default `gemini-2.5-flash`; model account availability is not live-verified). |
| **Groq** | `GROQ_API_KEY`, `GROQ_MODEL` | Groq-first intent parsing, notes, quizzes, and tutor text, plus Whisper `whisper-large-v3-turbo` STT fallback. |
| **OpenRouter** | `OPENROUTER_API_KEY`, `OPENROUTER_MODEL` | Multi-model OpenAI-compatible fallback (`HTTP-Referer` & `X-Title` headers); configured model must end with `:free`. |
| **Mistral AI** | `MISTRAL_API_KEY`, `MISTRAL_MODEL` | Open-weights European LLM fallback (`api.mistral.ai/v1`). |
| **NVIDIA NIM** | `NVIDIA_API_KEY`, `NVIDIA_MODEL` | Accelerated NIM chat completion fallback (`integrate.api.nvidia.com/v1`). |
| **Hugging Face** | `HF_TOKEN` or `HUGGINGFACE_API_KEY`, `HUGGINGFACE_MODEL` | Router inference fallback (`router.huggingface.co/v1`). |
| **Cohere** | `COHERE_API_KEY`, `COHERE_CHAT_MODEL`, `COHERE_RERANK_MODEL` | `/v2/chat` LLM fallback + `/v2/rerank` chunk relevance ranking for long textbooks (`rerankContext`). |
| **YouTube Data API v3** | `YOUTUBE_API_KEY` | Official YouTube search (`safeSearch=strict`) + `videos.list` duration enrichment; returns HTTP 503 if unset. |
| **OpenAlex** | *(none required; optional `OPENALEX_API_KEY` / `OPENALEX_MAILTO`)* | Academic paper search (`api.openalex.org/works`) with inverted abstract reconstruction and citation counts. |
| **Deepgram** | `DEEPGRAM_API_KEY` | Primary speech-to-text (`/v1/listen?model=nova-2`) for Student AI Call recordings. |
| **ElevenLabs** | `ELEVENLABS_API_KEY`, `ELEVENLABS_MODEL` | Cloud TTS (`/v1/text-to-speech/:id`) with stability/style/speed + MP3 export; voice IDs are selected from the server-returned voice list or the current server default. Browser Web Speech is the fallback when the key is unset. |
| **Resend** | `RESEND_API_KEY`, `RESEND_FROM_EMAIL` | Transactional email sharing (`POST /api/share/email`) for Teacher assessments & notes. |
| **Sentry** | `SENTRY_DSN` | Secret-scrubbed server error envelope reporting (`server/sentry.ts`). |
| **Supabase** | `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` | JWT Auth, RBAC profiles, private Storage helpers, owner-scoped projects/materials/exports, student quiz/Blurting evidence, and orchestration memory (migrations 001–005). |
