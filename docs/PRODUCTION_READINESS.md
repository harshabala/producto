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

## After (this branch)

| # | Dimension | Before | After | Evidence |
|---|-----------|--------|-------|----------|
| 1 | Build and run reproducible | 6 | 9 | `npm ci`, build, standalone output, `.nvmrc`, Dockerfile built and run locally (health 200, auth 401). Not 10: GitHub CI could not be observed running. |
| 2 | Tests | 0 | 8 | 78 tests (unit + route-level with mocked fetch, middleware, storage rotation) and an e2e smoke script against a production build. Statement coverage about 54 percent overall; core security and scheduling logic is covered, provider adapters (Google, Outlook, iCloud parsing) and the UI component are not. |
| 3 | Static quality | 3 | 9 | ESLint (ts, react-hooks, jsx-a11y) and `tsc --noEmit` clean with zero warnings. No formatter configured. |
| 4 | Security and privacy | 3 | 8 | See controls in SECURITY.md. `npm audit` 0 vulnerabilities. Remaining: single shared access token (no per-user identity), CSP needs `unsafe-inline`, in-memory limits, Outlook tokens not revocable upstream, API key in browser localStorage. |
| 5 | Reliability | 3 | 8 | Timeouts on all outbound calls, refresh de-duplication, replay-safe confirm, no silent store reset, store backup on write, generic API errors. Not 10: no retries/backoff, no partial-failure rollback across providers. |
| 6 | Config and deploy | 3 | 9 | `.env.example` complete, startup validation, Dockerfile, DEPLOY.md, CHANGELOG, version 0.3.0, lockfile. |
| 7 | CI | 0 | 7 | `.github/workflows/ci.yml` runs lint, typecheck, test, build, smoke, audit, docker build. Same commands pass locally; GitHub Actions is currently failing account-wide so a green run is unverified; actionlint not available locally. |
| 8 | Docs | 4 | 9 | README, AGENTS.md, ARCHITECTURE.md, CONTRIBUTING.md, SECURITY.md, PRIVACY.md, DEPLOY.md, RUNBOOK.md, CHANGELOG.md. |
| 9 | UX, accessibility, performance | 4 | 7 | Error boundaries, skip link, live regions, focus styles, reduced motion, responsive layout, focusable FullCalendar events and a text event list. No automated a11y audit or screen-reader testing was done, and FullCalendar's own grid semantics were not independently verified. |
| 10 | Operability | 1 | 8 | `/api/health`, JSON redacting logs, startup validation, runbook with key rotation and incident steps. No metrics or tracing. |

Not applicable / not present: Supabase, SQL migrations and RLS (storage is a local encrypted file; no database exists in this repository).

### Blocked on owner

- Create real Google and Microsoft OAuth app registrations, register the production redirect URIs and supply client credentials (not tested against real providers by design; all tests use mocks).
- Choose and add a LICENSE (none exists; not added).
- Provision hosting, TLS, a persistent volume, and generate `TOKEN_STORE_SECRET` and `APP_ACCESS_TOKEN` in a secret manager.
- Decide whether to add per-user accounts (and a Supabase or SQL backend with RLS); required before multi-user hosting.
- Fix GitHub Actions billing and confirm the CI workflow turns green.
- Manual end-to-end check with real accounts (Google, Outlook, iCloud app-specific password) and screen-reader/keyboard review of the calendar.
