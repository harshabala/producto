# Contributing

1. Use a branch off `main` and open a PR. Do not commit `.env*` or `.producto/`.
2. Run `npm ci`, then `npm run check` (lint + typecheck + tests). For changes touching routes or middleware also run `npm run build && npm run smoke`.
3. Tests live in `tests/`. Mock every provider call (`vi.stubGlobal("fetch", ...)`); tests must never use real credentials or call real calendar APIs.
4. Security rules for new code: validate input with zod and size limits, call `guard()` in state-changing routes, send credentials only through `assertSafeOutboundUrl`, log with `lib/log.ts` (never raw errors, tokens or event content), keep plan routes side-effect free.
5. Add an entry to `CHANGELOG.md`.
