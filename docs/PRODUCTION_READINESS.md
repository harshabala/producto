# Production readiness

Audit date: 2026-10-12. Scores are 0-10; 10 means verifiably complete.

## Baseline (before this work)

| # | Dimension | Score | Evidence |
|---|-----------|-------|----------|
| 1 | Build and run reproducible | 6 | Lockfile present, `npm ci` and `next build` succeed. No pinned Node version, no container. |
| 2 | Tests | 0 | No test runner, no tests. |
| 3 | Static quality | 3 | `tsc --noEmit` clean. `next lint` has no config and stops at an interactive prompt, so lint cannot run. |
| 4 | Security and privacy | 3 | See findings below. `npm audit`: 1 critical (next), 4 high. |
| 5 | Reliability | 3 | No fetch timeouts or retries, no token refresh de-duplication, confirm is replayable (duplicate events), error text from providers surfaced raw. |
| 6 | Config and deploy | 3 | `.env.example` partial, no startup validation, silent insecure default encryption secret, no deploy doc, no CHANGELOG. |
| 7 | CI | 0 | No workflows. |
| 8 | Docs | 4 | README, AGENTS.md, short architecture note. Missing CONTRIBUTING, SECURITY, PRIVACY, runbook. |
| 9 | UX, accessibility, performance | 4 | Labelled form fields. No error boundaries, no skip link, calendar keyboard access relies solely on FullCalendar defaults. |
| 10 | Operability | 1 | No health endpoint, no structured logging, no runbook. |

### Baseline security findings

- No application-level authentication: every API route is open to anyone who can reach the server.
- No CSRF or same-origin check on state-changing POST routes.
- No rate limiting on any route, including routes that call paid LLM APIs.
- iCloud `calendarUrl` accepts any https host. Apple ID and app-specific password are sent with HTTP Basic auth to that host (SSRF and credential exfiltration). `/api/calendars/select` stores an arbitrary iCloud calendar id that is later used as a request URL.
- LLM `baseUrl` and `ollamaBaseUrl` are user supplied and fetched server-side without host restrictions (SSRF).
- ICS generation does not neutralise carriage returns, so event titles can inject extra ICS properties.
- OAuth state is validated and single use, but is not bound to the browser session (no cookie binding), and Google/Outlook do not use PKCE. `returnTo` accepts `//host` (open redirect via protocol-relative URL).
- OAuth error text is reflected into redirect query strings.
- `TOKEN_STORE_SECRET` silently falls back to a published default. Store has no key id, so rotation is not possible. Corrupt or undecryptable store silently resets to empty and is then overwritten.
- No upstream token revocation on disconnect.
- Request bodies (`existingEvents: any[]`, prompt, image base64) have no size limits. Plans are stored in memory without expiry.
- Gemini API key travels in the URL query string (provider requirement, but it must never be logged).
- No security headers.
- No Supabase project, migrations or RLS exist in this repository (storage is a local AES-256-GCM file). RLS is therefore not applicable today.
