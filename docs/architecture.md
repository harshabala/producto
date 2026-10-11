# Architecture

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
9. Connector writes to provider APIs using selected calendars.
10. For no-skip paths, provider-native recurrence is used where supported.

## Auth + Provider Model

- Google and Outlook use OAuth authorization code flow with refresh token renewal.
- iCloud uses CalDAV credentials (Apple ID + app-specific password + calendar URL).
- Auth state (tokens, iCloud credentials, selected calendars) is encrypted at rest via `AES-256-GCM`.
- OAuth `state` nonce cache remains ephemeral in memory.
- Connection status is exposed via `/api/auth/status`.
- Disconnect is handled via `/api/auth/disconnect`.

## Calendar Selection Layer

- Calendar lists are fetched per connected provider via `/api/calendars/list`.
- User-selected destination calendar is persisted and reused for reads/writes.
- Selection updates are handled via `/api/calendars/select`.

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

## Current Limitations

- Storage is encrypted but still single-tenant/local-process scoped.
- iCloud discovery coverage depends on CalDAV collection structure and may return only configured calendar in restrictive setups.
- Recurrence conflict preview is bounded by expansion limits, while provider-native series may continue beyond that window.

## Security + Reliability Next

- Add authenticated users and per-user key management/KMS integration.
- Add user-scoped persistent database backing (instead of one local encrypted file).
- Add provider sync reconciliation jobs and webhook/delta processing.
- Expand recurrence/timezone normalization and cross-provider parity handling.
