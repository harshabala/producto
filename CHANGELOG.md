# Changelog

## 0.3.0 (unreleased)

### Security
- Access token middleware, security headers, same-origin/CSRF checks, per-route rate limits, request size limits.
- OAuth: PKCE, browser-bound single-use state, sanitised redirects and errors, minimal Google scopes, Google token revocation on disconnect, de-duplicated refresh.
- SSRF protection for CalDAV (iCloud allowlist) and LLM base URLs; provider requests have timeouts.
- Encrypted store: required strong key in production, key id and rotation (`TOKEN_STORE_SECRET_PREVIOUS`), no silent reset on corrupt data, backup on write, 0600 permissions.
- Confirm is explicit (`confirmed: true`), single use and replay-safe. Planner prompts treat events and requests as untrusted; drafts are bounded and sanitised. ICS CR/LF injection fixed.
- Gemini API key moved from the URL to a header.

### Added
- `/api/health`, startup environment validation, structured redacting logger, error boundaries, skip link, ARIA live regions, keyboard-focusable events and text event list.
- Vitest suite (unit + route tests with mocked providers), end-to-end smoke script, Dockerfile, CI workflow, deploy and runbook docs, SECURITY, PRIVACY, CONTRIBUTING.

### Changed
- `POST /api/chat/confirm` now requires `confirmed: true` and a UUID plan id (the bundled UI sends it).
- Production requires `TOKEN_STORE_SECRET`, `APP_ACCESS_TOKEN`, `APP_BASE_URL`.

## 0.2.0
- ESLint and Vitest tooling, Next.js security update.
