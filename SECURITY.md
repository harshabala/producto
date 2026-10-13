# Security

## Reporting

Report vulnerabilities privately to the repository owner (GitHub security advisory on this repository). Do not open public issues with exploit details.

## Controls

| Area | Control |
|------|---------|
| Access | `APP_ACCESS_TOKEN` enforced by `middleware.ts` (HTTP Basic, constant-time compare). Required in production unless `ALLOW_UNAUTHENTICATED=true`. `/api/health` is exempt. |
| CSRF | State-changing routes require `application/json`, reject `Sec-Fetch-Site: cross-site` and mismatched `Origin`. |
| Rate limiting | Per client IP, per route (e.g. plan 20/min, confirm 10/min, iCloud connect 10/min). In memory, per instance. |
| OAuth | Authorization code + PKCE S256, single-use 10 minute state bound to an HttpOnly SameSite=Lax cookie, redirect URIs fixed by server config (must be registered with the provider), `returnTo` limited to same-site relative paths, only fixed error codes reflected, least-privilege scopes. |
| Token handling | AES-256-GCM at rest, scrypt-derived key, key id + rotation, 0600 file mode, never logged. Refresh is de-duplicated. Disconnect revokes Google tokens upstream. |
| SSRF | CalDAV requests only to `*.icloud.com` (extend with `ICLOUD_CALDAV_ALLOWED_HOSTS`); LLM URLs must be https and public unless explicitly allowed; DNS answers checked; redirects are not followed; 15-60 s timeouts. |
| LLM safety | Output is a proposal only. Creation needs an explicit `confirmed: true` request for a specific plan id. Untrusted data is delimited in prompts; sizes, counts and date ranges are bounded; control characters stripped. |
| Input | zod schemas on every route, body size limits (64 KiB JSON, 12 MiB image), timezone and model-name validation. |
| Headers | CSP, X-Frame-Options DENY, nosniff, Referrer-Policy, Permissions-Policy, HSTS (production), `Cache-Control: no-store`. |
| Dependencies | `npm audit --audit-level=high` runs in CI. |

## Known gaps and decisions

- Single shared access token, not per-user identity. Do not expose an unauthenticated instance to the internet.
- Gemini requires the API key to be sent to Google; it is sent as a header, never in the URL, and never logged.
- The user's LLM API key lives in browser localStorage (convenience); anyone with browser access can read it.
- Microsoft offers no revocation endpoint for this flow. Remove access at account.microsoft.com/privacy/app-access after disconnecting.
- CSP allows `'unsafe-inline'` scripts/styles (Next.js inline bootstrap and FullCalendar styles); a nonce-based CSP is future work.
- In-memory state (rate limits, pending OAuth states, plans) is lost on restart and is not shared across replicas.
- No Supabase or database exists in this repository, so there are no migrations or RLS policies to review.
