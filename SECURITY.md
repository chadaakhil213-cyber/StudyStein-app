# Security Notes

## Scope

This build is a single-user, plain-local Windows application bound to `127.0.0.1`. It is not a multi-user service and must not be exposed to a LAN or public network without a security review and authentication. Browser origin restrictions are not a substitute for user authentication.

## Implemented controls

- API keys are read server-side from `.env`; status endpoints expose booleans only.
- `.env`, database, uploads, exports, temporary render output, and dependencies are excluded from Git.
- API JSON is bounded; uploads are capped, type-allowlisted and checked against common file signatures.
- Stored upload names use random UUIDs, rather than the user-supplied filename.
- Provider requests have timeouts; lesson output is schema-validated.
- Express uses Helmet security headers, explicit local CORS origin, request-rate limits and loopback binding.
- Download endpoints accept export IDs only, check completion status and constrain resolved paths to the export directory.
- The service worker never stores `/api` data, uploaded content or exported files.

## Known limitations and deployment requirements

Local mode does not authenticate users and uses one local SQLite database. Do not expose it to other devices. File-signature and extension checks reduce accidental type mismatch but do not constitute malware scanning; do not upload untrusted files. PDF/DOCX/PPTX parsers process user-selected content locally. Tesseract.js may download language data at first OCR use. Provider APIs receive the prompt and explicitly selected source text; review each provider's retention and processing terms before using sensitive content. YouTube queries are sent to Google. Browser-generated interactive exports use local lesson content only.

Before any hosted or shared-user deployment, add authentication, per-user authorization and storage isolation, CSRF protections appropriate to the auth model, robust content scanning and quotas, HTTPS, audit logging without secrets, retention/deletion workflows, dependency scanning, and an operational incident plan. Never store student personal data without an explicit privacy review.
