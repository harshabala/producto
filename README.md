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

Other scripts: `npm run build`, `npm start`, `npm run lint`, `npm run typecheck` (`tsc --noEmit`). There is no automated test suite yet.

## Environment Variables

```env
APP_BASE_URL=http://localhost:3000

GOOGLE_CLIENT_ID=
GOOGLE_CLIENT_SECRET=
GOOGLE_REDIRECT_URI=http://localhost:3000/api/auth/google/callback

OUTLOOK_CLIENT_ID=
OUTLOOK_CLIENT_SECRET=
OUTLOOK_REDIRECT_URI=http://localhost:3000/api/auth/outlook/callback

# Required for secure at-rest token encryption in production.
TOKEN_STORE_SECRET=replace-with-long-random-secret

# Optional override (default: <project>/.producto/auth-store.enc)
TOKEN_STORE_PATH=
```

LLM provider settings (provider, model, API key, base URL) are supplied per request from the app UI (`llm` object in `app/api/chat/plan/route.ts`), not from `.env`.

## Provider Connection Notes

- Google: create OAuth credentials in Google Cloud Console and set redirect URI to `/api/auth/google/callback`.
- Outlook: create app registration in Azure/Microsoft Entra and set redirect URI to `/api/auth/outlook/callback`.
- iCloud: Apple does not expose a general Calendar OAuth API like Google/Outlook. Use:
  - Apple ID email
  - app-specific password
  - direct CalDAV calendar URL

## API Surface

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

## Production Hardening (Next)

1. Add authenticated users and user-scoped encrypted key management (KMS/HSM-backed).
2. Move from single local encrypted store to tenant/user partitioned persistent storage.
3. Add provider sync reconciliation jobs and webhook/delta processing.
4. Expand iCloud calendar discovery/picker flow across full CalDAV principal/home traversal.
5. Add richer recurrence semantics and timezone normalization for edge cases.

## License

No license file is included; all rights reserved by the owner unless stated otherwise.
