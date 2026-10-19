# Changelog

## Unreleased

### Fixed
- Planner prompts now state the user's current local date and offset, so "tomorrow" and "next Monday" resolve correctly.
- Times are interpreted in the user's timezone everywhere: offset-less model output, recurrence expansion (local weekdays, stable across DST), all-day dates, Google `timeZone` (required for recurring events), Outlook local wall clock and `recurrenceTimeZone`, iCloud `BYDAY`. Offline fallbacks schedule in local time.
- iCloud events with `TZID` were read as UTC; recurring iCloud events were not expanded for conflict checks.
- Google and Outlook event listings now follow pagination.
- A provider failing after another succeeded no longer lets a retry duplicate events (207 with created events and failures).
- Planning failed for anyone with more than 100 loaded events; the UI now sends at most 100 upcoming events with bounded fields.
- Under `next dev`, confirm could not find plans and OAuth callbacks could not find their state (per-route module copies).
- Dark mode contrast (buttons, status chips, calendar headers) now meets 4.5:1.
- All-day events render as all-day in the calendar.

### Added
- JSON output mode for OpenAI, Gemini and Ollama; tolerant JSON extraction; real image MIME types.
- Accessible names for the composer and image input, Ctrl/Cmd+Enter to submit, upcoming-events text list.
- Offline parser understands time ranges ("6:30-7:30 PM") and plain activities ("gym every day").
- Provider adapter, timezone, LLM adapter and additional route tests (78 to 140 tests).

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
