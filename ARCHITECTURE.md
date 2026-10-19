# Architecture

Request path: browser -> `middleware.ts` (access token, security headers) -> route handler (`guard()`: same-origin, JSON content type, rate limit; body size limit; zod validation) -> library code -> provider.

## End-to-End Flow

1. User enters a natural-language request or uploads an image.
2. Frontend sends plan/ingest request with selected providers and LLM config.
3. Backend LLM router uses primary model and optionally falls back to Ollama.
4. Planner parses strict JSON drafts, including optional recurrence metadata.
5. User reviews summary and confirms.
6. Confirm API expands recurrence into occurrences for conflict simulation.
7. Confirm API pulls existing provider events and runs overlap conflict detection.
8. Conflict strategy is applied:
   - `abort`: return conflicts only.
   - `skip`: create only non-conflicting occurrences (expanded single events).
   - `force`: submit drafts as-is.
9. Connector writes to provider APIs using selected calendars. Providers are written one after another; if one fails after events were created elsewhere, the response is 207 with `events` and `failures` and the plan is consumed (no duplicate on retry). Only when nothing was created is the plan released for retry.
10. For no-skip paths, provider-native recurrence is used where supported.

## Time zones

- The browser sends its IANA zone with every plan or image request; it is stored with the plan (`lib/store/runtimeStore.ts`).
- `lib/time/zone.ts` (Intl only, no dependency) converts between instants and local wall-clock time. Planner prompts include the current local date and offset; model times without an offset are read in the user's zone.
- Drafts store timed events as UTC instants and all-day events as `YYYY-MM-DDT00:00:00.000Z` local dates with an exclusive end. Conflict checks treat all-day items as the user's local day.
- Recurrence expansion follows local weekdays and wall-clock time. Google gets local `dateTime` + `timeZone`; Outlook gets local wall clock + IANA zone and `recurrenceTimeZone`; iCloud gets a UTC `DTSTART` with `BYDAY` shifted to UTC weekdays (no `VTIMEZONE`, so iCloud series drift an hour across DST).
- RRULE text for Google and iCloud comes from one builder, `lib/calendar/rrule.ts`.

## Auth + Provider Model

- Google and Outlook use OAuth authorization code flow with refresh token renewal.
- iCloud uses CalDAV credentials (Apple ID + app-specific password + calendar URL).
- Auth state (tokens, iCloud credentials, selected calendars) is encrypted at rest via `AES-256-GCM` with a scrypt-derived key. The envelope carries a key id; `TOKEN_STORE_SECRET_PREVIOUS` enables rotation (read with old key, re-encrypted with the new one). An undecryptable or corrupt store raises an error and is never silently reset; the previous version is kept as `.bak`.
- OAuth uses a single-use `state` (in memory, 10 minute TTL) bound to the initiating browser by an HttpOnly cookie, plus PKCE (S256). Only fixed error codes are reflected to the UI. Scopes: Google `calendar.events` and `calendar.calendarlist.readonly` (+ `openid email`); Microsoft `Calendars.ReadWrite`, `User.Read`, `offline_access`.
- Access tokens refresh through a de-duplicated in-flight promise per provider.
- Disconnect revokes Google tokens upstream (best effort) and always deletes local tokens.
- Connection status is exposed via `/api/auth/status`.
- Disconnect is handled via `/api/auth/disconnect`.

## In-memory state

Pending plans, OAuth state, rate-limit buckets, provider errors and the decrypted store cache live in process-wide singletons (`lib/store/processSingleton.ts`). `next dev` loads a module once per route bundle, so plain module-level maps would not be shared between, for example, the plan and confirm routes.

## Calendar Selection Layer

- Calendar lists are fetched per connected provider via `/api/calendars/list`.
- User-selected destination calendar is persisted and reused for reads/writes.
- Selection updates are handled via `/api/calendars/select`.

## Safety invariants

- Plan routes never call calendar providers. Creation only happens in `/api/chat/confirm` with `confirmed: true`; a plan is claimed atomically and deleted after success (no replay), released on conflict or failure.
- All outbound requests carrying credentials go through `lib/security/netGuard.ts` (HTTPS, no credentials in URL, no private/loopback/link-local ranges, DNS results checked, iCloud host allowlist `*.icloud.com`). LLM base URLs follow the same rules; private hosts are allowed only when `LLM_ALLOW_PRIVATE_HOSTS=true` (default in development) or equal the server-configured `OLLAMA_BASE_URL`.
- Model output and client-supplied context are untrusted: planner prompts delimit them, schemas bound size and count, text is stripped of control characters, implausible dates are dropped, ICS output neutralises CR/LF.
- Logs go through `lib/log.ts` (JSON lines, redacts token/secret/title/description fields; errors log type only).

## Core Modules

- `lib/llm/adapters.ts`: Cloud/local model adapters.
- `lib/llm/router.ts`: Provider fallback orchestration.
- `lib/scheduling/planner.ts`: Prompt contracts + JSON parsing.
- `lib/scheduling/recurrence.ts`: Recurrence expansion engine.
- `lib/scheduling/conflicts.ts`: Interval overlap conflict detection.
- `lib/calendar/connectors.ts`: Provider dispatch + unified list/create orchestration + calendar selection.
- `lib/calendar/providers/*.ts`: Google, Outlook, and iCloud provider integrations.
- `lib/auth/secureStorage.ts`: Encrypted file-backed storage.
- `lib/auth/providerStore.ts`: Token/credential/selection abstraction.
- `lib/auth/oauthFlow.ts`: PKCE, state binding cookie, return-path sanitising.
- `lib/security/*`: SSRF guard, rate limiter, request guards, shared schemas.
- `lib/env.ts` + `instrumentation.ts`: startup configuration validation. `app/api/health`: liveness.

## Current Limitations

- Storage is encrypted but still single-tenant/local-process scoped.
- iCloud discovery coverage depends on CalDAV collection structure and may return only configured calendar in restrictive setups.
- Recurrence conflict preview is bounded by expansion limits, while provider-native series may continue beyond that window.

## Roadmap

- Add authenticated users and per-user key management/KMS integration (a Supabase or SQL backend with RLS would be introduced with this).
- Add user-scoped persistent database backing (instead of one local encrypted file).
- Add provider sync reconciliation jobs and webhook/delta processing.
- Expand recurrence/timezone normalization and cross-provider parity handling.
