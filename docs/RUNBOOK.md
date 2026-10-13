# Runbook

## Health
`GET /api/health`: 200 ok, 503 degraded (configuration invalid; no secrets in the body). Logs are JSON lines on stdout with fields `ts`, `level`, `msg`. Set `LOG_LEVEL=debug` temporarily for more detail. Titles, prompts, tokens and upstream error text are never logged.

## Common problems

| Symptom | Cause | Action |
|---------|-------|--------|
| Container exits with "Invalid configuration" | Missing or weak production env | Read `config error` log lines, fix variables (names only are logged) |
| "Auth store could not be decrypted" in API errors/logs | Wrong `TOKEN_STORE_SECRET` | Restore the right secret, or put the old one in `TOKEN_STORE_SECRET_PREVIOUS`. As last resort move the store aside (a `.bak` exists) and reconnect providers |
| OAuth "invalid_state" | State expired (10 min), server restarted mid-flow, cookies blocked, or different browser | Retry the connection |
| 429 responses | Rate limit | Wait for `Retry-After`; adjust limits in code if legitimate |
| 403 on POST | Cross-origin or missing JSON content type; proxy not forwarding `Host` | Forward the original host header |
| iCloud connect "URL host is not allowed" | calendar URL not on icloud.com | Use the CalDAV URL from Apple; extend `ICLOUD_CALDAV_ALLOWED_HOSTS` only for trusted hosts |
| Plan always uses the heuristic parser | LLM unreachable/blocked (private URL in production) | Check provider key; set `OLLAMA_BASE_URL` for a trusted local Ollama |

## Key rotation
1. Generate a new secret. 2. Set `TOKEN_STORE_SECRET_PREVIOUS=<old>` and `TOKEN_STORE_SECRET=<new>`. 3. Restart and use the app once (the store is re-encrypted on first read; log line "auth store re-encrypted"). 4. Remove `TOKEN_STORE_SECRET_PREVIOUS`.

## Incident: suspected token exposure
Disconnect all providers in the UI (revokes Google), revoke Outlook access at account.microsoft.com/privacy/app-access, revoke the Apple app-specific password at appleid.apple.com, rotate `TOKEN_STORE_SECRET` and `APP_ACCESS_TOKEN`, delete the store file.

## Crash handling
Unhandled UI errors show an error boundary page; API errors return generic JSON without internals. The container restarts per your orchestrator policy; state held in memory (pending plans, OAuth states) is lost and users simply retry.
