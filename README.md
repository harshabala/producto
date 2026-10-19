# Producto

AI-native calendar app with conversational scheduling, image ingestion, multi-provider calendar sync, conflict detection, recurrence support, encrypted credential storage, and calendar selection per provider.

## What Works

- Natural language planning with model-generated drafts and explicit confirmation.
- LLM provider routing: OpenAI, Gemini, OpenAI-compatible endpoint, and Ollama fallback.
- Image-to-event extraction with the same confirm-before-create flow.
- Real calendar provider integrations:
  - Google Calendar (OAuth 2.0)
  - Outlook Calendar / Microsoft Graph (OAuth 2.0)
  - iCloud Calendar via CalDAV (Apple app-specific password)
- Encrypted token/credential storage at rest (`AES-256-GCM`) for OAuth tokens, iCloud credentials, and selected calendar metadata.
- Calendar selection layer per provider (choose which calendar receives writes).
- Conflict detection before event creation.
- Conflict resolution strategies: `abort`, `skip`, `force`.
- Provider-native recurring series creation when strategy allows:
  - Google RRULE recurrence
  - Outlook Graph recurrence pattern/range
  - iCloud ICS RRULE
- Recurrence expansion fallback for conflict-aware skip behavior.
- Timezone aware end to end: the planner is told the user's current local date, times without an offset are read in the user's timezone, recurrences follow local weekdays and wall-clock time across DST, and all-day events stay on their local date.
- Complete conflict data: Google and Outlook listings are paginated, iCloud honours `TZID` and asks the server to expand recurring events.
- Partial failures are safe: if one provider fails after another succeeded, the created events are kept and reported (HTTP 207) and the plan is closed, so a retry cannot duplicate them.
- Works without a model: an offline parser drafts simple requests ("block 6:30-7:30 PM for badminton for the next 6 days") and says so.
- Unified calendar rendering with provider-level colors.
- Light and dark mode.

## Stack

- Next.js (App Router) + TypeScript
- FullCalendar (open-source calendar UI framework)
- Zod request validation

## Local Run

1. Install dependencies:

```bash
npm install
```

2. Configure environment:

```bash
cp .env.example .env.local
```

3. Start the app:

```bash
npm run dev
```

4. Open [http://localhost:3000](http://localhost:3000)

Scripts: `npm run lint`, `npm run typecheck`, `npm test`, `npm run test:coverage`, `npm run build`, `npm start`, `npm run smoke` (end-to-end smoke against a production build, no provider credentials needed), `npm run audit`, `npm run check` (lint + typecheck + tests). Node 22 (`.nvmrc`; engines `>=20.9`).

## Configuration

All variables are documented in `.env.example`. Startup validates them (`instrumentation.ts`, `lib/env.ts`) and `GET /api/health` reports configuration status. In production the server refuses to start without a 32+ character `TOKEN_STORE_SECRET`, an `APP_ACCESS_TOKEN` (HTTP Basic password, or `ALLOW_UNAUTHENTICATED=true` behind your own authenticating proxy) and an `APP_BASE_URL`.

LLM provider settings (provider, model, API key, base URL) are supplied per request from the app UI, not from `.env`. The key is kept in the browser (localStorage) and sent to this server only to call the chosen provider; see [PRIVACY.md](PRIVACY.md).

## Safety model

Planning never writes to a calendar. `POST /api/chat/plan` and `POST /api/image/ingest` only return a proposed plan; events are created solely by `POST /api/chat/confirm`, which requires `confirmed: true`, is single use per plan and re-checks conflicts. See [SECURITY.md](SECURITY.md).

Deployment: [docs/DEPLOY.md](docs/DEPLOY.md). Operations: [docs/RUNBOOK.md](docs/RUNBOOK.md). Contributing: [CONTRIBUTING.md](CONTRIBUTING.md). Production readiness scorecard: [docs/PRODUCTION_READINESS.md](docs/PRODUCTION_READINESS.md).

## Provider Connection Notes

- Google: create OAuth credentials in Google Cloud Console and set redirect URI to `/api/auth/google/callback`.
- Outlook: create app registration in Azure/Microsoft Entra and set redirect URI to `/api/auth/outlook/callback`.
- iCloud: Apple does not expose a general Calendar OAuth API like Google/Outlook. Use:
  - Apple ID email
  - app-specific password
  - direct CalDAV calendar URL

## API Surface

- `GET /api/health` (unauthenticated liveness and config status)
- `GET /api/auth/status`
- `GET /api/auth/google/start`, `GET /api/auth/google/callback`
- `GET /api/auth/outlook/start`, `GET /api/auth/outlook/callback`
- `POST /api/auth/icloud/connect`
- `POST /api/auth/disconnect`
- `GET /api/calendars/list`
- `POST /api/calendars/select`
- `POST /api/chat/plan`
- `POST /api/chat/confirm`
- `POST /api/image/ingest`
- `GET /api/calendar/events`

## Important Files

- `components/SmartCalendarApp.tsx` - main product UI and interaction flow.
- `lib/auth/secureStorage.ts` - encrypted file-backed storage for provider credentials.
- `lib/auth/providerStore.ts` - provider state/token/selection abstraction.
- `lib/calendar/connectors.ts` - provider-aware event read/write orchestration.
- `lib/calendar/providers/google.ts` - Google Calendar API integration.
- `lib/calendar/providers/outlook.ts` - Microsoft Graph Calendar integration.
- `lib/calendar/providers/icloud.ts` - iCloud CalDAV integration.
- `lib/scheduling/recurrence.ts` - recurrence expansion engine.
- `lib/scheduling/conflicts.ts` - overlap conflict detection.
- `app/api/chat/confirm/route.ts` - recurrence + conflict strategy + creation orchestration.

## Known limitations

- Single tenant: one encrypted store shared by everyone who holds the access token. No per-user accounts, no Supabase or SQL database (so no migrations or row-level security exist to review).
- Rate limits, OAuth state and pending plans are in memory: run a single instance or sticky sessions.
- Outlook tokens cannot be revoked programmatically; disconnect removes them locally (see SECURITY.md).
- Recurring iCloud series are written with a UTC start, so their local time shifts by an hour across a DST change (Google and Outlook series are written in the user's timezone and do not).
- All-day and "free" events count as conflicts.
- Provider behaviour has been verified against recorded API shapes with mocks only, not against live accounts; see `docs/plans/2026-10-19-path-to-10.md` for the manual checks still needed.

## License

No license file is included; all rights reserved by the owner unless stated otherwise.
