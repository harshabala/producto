# AGENTS.md

Next.js 15 (App Router) + TypeScript AI calendar app: conversational scheduling over Google, Outlook and iCloud calendars.

- Install: `npm install`; dev: `npm run dev`; checks: `npm run lint`, `npm run typecheck`; build: `npm run build`. No tests exist.
- Env var names are in `.env.example`; copy to `.env.local`. Never commit `.env*` or the encrypted store (`.producto/`).
- Architecture notes: `docs/architecture.md`. Event creation flow: `app/api/chat/confirm/route.ts`.
- Default branch is `main`; use a branch and PR.
