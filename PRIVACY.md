# Privacy

Producto is self-hosted. The operator runs the server; no data is sent to the project authors and the app contains no analytics or telemetry.

## Data handled

| Data | Where it lives | Leaves the server to |
|------|----------------|----------------------|
| OAuth tokens (Google, Outlook), Apple ID, app-specific password, selected calendar ids | Encrypted file (`TOKEN_STORE_PATH`, AES-256-GCM) | The matching provider only |
| Calendar events (titles, times, descriptions, locations) | Provider; a bounded in-memory cache of events created in this session | The LLM provider you configured (up to 40 existing event titles and times as planning context, plus your prompt or image) |
| Prompts and images | In memory during the request | Your chosen LLM provider (OpenAI, Gemini, an OpenAI-compatible endpoint or Ollama) |
| LLM API key | Your browser localStorage; sent per request | The LLM provider you selected |
| Logs | stdout, JSON lines | Wherever you ship them. Tokens, secrets, titles, descriptions, prompts and error messages are redacted or omitted. |

Pending plans live in memory for 30 minutes and are deleted after confirmation.

## Your controls

- Disconnect a provider in the UI: local tokens and selections are deleted (Google tokens are revoked upstream).
- Delete the store file to remove all stored credentials.
- Use Ollama to keep prompts and images on your own hardware.
- Review your LLM provider's privacy terms; they apply to prompts and images you send.
