# API Configuration

All provider requests originate from the Express process on `127.0.0.1:3001`. Keys are read with dotenv from the local `.env`; no key is returned from the API, rendered to React, or included in export files.

## AI adapters

Set `AI_PROVIDER_ORDER` to a comma-separated sequence of `gemini`, `groq`, and `openrouter`. The default is `gemini,groq,openrouter`. A configured provider is tried in order; request/JSON/schema errors advance to the next configured provider. Calls use a 55-second timeout and structured JSON validation before a lesson is saved. Endpoint authentication failures, provider rate limits, unsupported models, and timeouts are reported without exposing credential values.

| Provider | Environment variables | Current default model |
|---|---|---|
| Gemini | `GEMINI_API_KEY`, optional `GEMINI_MODEL` | `gemini-2.0-flash` |
| Groq | `GROQ_API_KEY`, optional `GROQ_MODEL` | `llama-3.3-70b-versatile` |
| OpenRouter | `OPENROUTER_API_KEY`, optional `OPENROUTER_MODEL` | `openai/gpt-4o-mini` |

Models and access change over time. Choose a model enabled for the supplied account and verify that it supports JSON output. API secrets are not requested in chat.

## YouTube Data API v3

`YOUTUBE_API_KEY` enables the official `search.list` endpoint. Search is restricted to video results with SafeSearch set to strict and a maximum of eight items; successful query results are cached in server memory for five minutes. Results are real YouTube IDs, titles, channels, thumbnails and URLs from the API; when unconfigured the feature returns an explicit error instead of fabricating links. The separate duration enrichment call is not implemented yet.

## Local health and status

- `GET /api/health`: local service health and timestamp.
- `GET /api/status`: provider configured booleans, provider order, upload cap, and local capability flags. It never returns a secret or a file-system path.
- `GET /api/youtube?q=...`: official video search; requires `YOUTUBE_API_KEY`.
- `POST /api/generate`, `POST /api/tutor`: provider-backed requests; require one configured AI provider.
