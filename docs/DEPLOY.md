# Deployment

## Requirements

- Node 22 or the provided container. One instance (state is in memory and a local encrypted file).
- A persistent volume for `TOKEN_STORE_PATH` (container default `/data/auth-store.enc`).
- HTTPS termination in front (reverse proxy or platform). The app sets HSTS in production.

## Required environment

`NODE_ENV=production`, `APP_BASE_URL` (https public URL), `TOKEN_STORE_SECRET` (32+ chars, `openssl rand -base64 48`), `APP_ACCESS_TOKEN` (16+ chars). Optional: Google and Outlook client credentials and redirect URIs, `LLM_ALLOW_PRIVATE_HOSTS`, `OLLAMA_BASE_URL`, `ICLOUD_CALDAV_ALLOWED_HOSTS`, `LOG_LEVEL`. See `.env.example`.

Register the redirect URIs `${APP_BASE_URL}/api/auth/google/callback` and `${APP_BASE_URL}/api/auth/outlook/callback` with the providers.

## Container

```bash
docker build -t producto .
docker run -d --name producto -p 3000:3000 -v producto-data:/data \
  --env-file /secure/path/producto.env producto
```

The image runs as a non-root user, exposes a health check on `/api/health`, and the server fails fast on invalid configuration (see logs).

## Without containers

```bash
npm ci && npm run build
NODE_ENV=production npm start
```

## Verify after deploy

`curl https://your-host/api/health` returns `{"status":"ok",...}`. Open the app (browser prompts for the access token as password), connect a provider, create a plan and confirm.

## Upgrade and rollback

Deploy the new image; the store format is forward compatible (v1 stores are re-encrypted as v2 on first read). Roll back by redeploying the previous image: a v2 store is readable only by this version or later, so keep the `.bak` file or a volume snapshot before upgrading across versions.

## Backups

Back up the volume holding the encrypted store and keep `TOKEN_STORE_SECRET` in your secret manager (without it the store is unreadable; users can simply reconnect providers).
