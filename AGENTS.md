# AGENTS.md

Next.js 15 (App Router) + TypeScript AI calendar app: conversational scheduling over Google, Outlook and iCloud calendars.

- Install: `npm install`; dev: `npm run dev`; checks: `npm run lint`, `npm run typecheck`; build: `npm run build`. Tests: `npm test` (Vitest, providers mocked); smoke: `npm run smoke`.
- Env var names are in `.env.example`; copy to `.env.local`. Never commit `.env*` or the encrypted store (`.producto/`).
- Architecture notes: `ARCHITECTURE.md`. Event creation flow: `app/api/chat/confirm/route.ts`.
- Default branch is `main`; use a branch and PR.
- Safety invariants: plan routes never create events (only `/api/chat/confirm` with `confirmed: true`); credentialed outbound requests go through `lib/security/netGuard.ts`; never log tokens or event content (`lib/log.ts`); tests must mock all provider calls. Do not read `.env*` files.
- Verify with `npm run check && npm run build && npm run smoke`.
