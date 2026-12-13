#!/usr/bin/env node
// End-to-end smoke test against a built server. No provider credentials; no outbound provider calls.
// Usage: npm run build && npm run smoke
import { spawn } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const port = Number(process.env.SMOKE_PORT ?? 3917);
const base = `http://127.0.0.1:${port}`;
const token = "smoke-access-token-0123456789";
const auth = { Authorization: `Basic ${Buffer.from(`u:${token}`).toString("base64")}` };

const env = {
  ...process.env,
  PORT: String(port),
  HOSTNAME: "127.0.0.1",
  NODE_ENV: "production",
  APP_BASE_URL: base,
  APP_ACCESS_TOKEN: token,
  TOKEN_STORE_SECRET: "smoke-secret-smoke-secret-smoke-secret-1",
  TOKEN_STORE_PATH: join(mkdtempSync(join(tmpdir(), "producto-smoke-")), "store.enc"),
  LOG_LEVEL: "error"
};

const server = spawn("npx", ["next", "start", "-p", String(port), "-H", "127.0.0.1"], { env, stdio: ["ignore", "pipe", "pipe"], detached: true });
let output = "";
server.stdout.on("data", (d) => (output += d));
server.stderr.on("data", (d) => (output += d));

const failures = [];
function check(name, ok, detail = "") {
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : ` ${detail}`}`);
  if (!ok) failures.push(name);
}

async function waitReady() {
  for (let i = 0; i < 60; i++) {
    try {
      const r = await fetch(`${base}/api/health`);
      if (r.status === 200) return;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`server did not become ready\n${output}`);
}

try {
  await waitReady();

  const health = await fetch(`${base}/api/health`);
  const hb = await health.json();
  check("health is ok without credentials", health.status === 200 && hb.status === "ok");

  const unauth = await fetch(`${base}/`);
  check("page requires access token", unauth.status === 401);

  const page = await fetch(`${base}/`, { headers: auth });
  const html = await page.text();
  check("page renders when authorised", page.status === 200 && html.includes("Producto"));
  check("security headers present", Boolean(page.headers.get("content-security-policy")) && page.headers.get("x-frame-options") === "DENY");

  const status = await fetch(`${base}/api/auth/status`, { headers: auth });
  const sb = await status.json();
  check("status API reports all providers disconnected", status.status === 200 && Object.values(sb.providers).every((p) => p.connected === false));

  const cross = await fetch(`${base}/api/chat/plan`, {
    method: "POST",
    headers: { ...auth, "Content-Type": "application/json", Origin: "https://evil.example" },
    body: "{}"
  });
  check("cross-origin POST blocked", cross.status === 403);

  const llmSsrf = await fetch(`${base}/api/chat/plan`, {
    method: "POST",
    headers: { ...auth, "Content-Type": "application/json", Origin: base },
    body: JSON.stringify({
      prompt: "x",
      timezone: "UTC",
      providers: ["google"],
      llm: { provider: "ollama", ollamaBaseUrl: "http://127.0.0.1:9", enableOllamaFallback: false }
    })
  });
  check("private LLM base URL rejected in production", llmSsrf.status === 400);

  const plan = await fetch(`${base}/api/chat/plan`, {
    method: "POST",
    headers: { ...auth, "Content-Type": "application/json", Origin: base },
    body: JSON.stringify({
      prompt: "study for exam for the next 3 days",
      timezone: "UTC",
      providers: ["google"],
      llm: { provider: "ollama", enableOllamaFallback: false }
    })
  });
  const pb = await plan.json();
  check("plan falls back to heuristic when LLM is unreachable", plan.status === 200 && Boolean(pb.planId), JSON.stringify(pb));

  const confirm = await fetch(`${base}/api/chat/confirm`, {
    method: "POST",
    headers: { ...auth, "Content-Type": "application/json", Origin: base },
    body: JSON.stringify({ planId: pb.planId, providers: ["google"] })
  });
  check("confirm without explicit confirmation is refused", confirm.status === 400);

  // The plan stored by /api/chat/plan must be visible to /api/chat/confirm (separate route bundles, one process).
  const confirmed = await fetch(`${base}/api/chat/confirm`, {
    method: "POST",
    headers: { ...auth, "Content-Type": "application/json", Origin: base },
    body: JSON.stringify({ planId: pb.planId, confirmed: true, providers: ["google"] })
  });
  const cb = await confirmed.json();
  check("confirm finds the plan and refuses a disconnected provider", confirmed.status === 400 && /not connected/i.test(cb.error ?? ""), `${confirmed.status} ${JSON.stringify(cb)}`);

  const ssrf = await fetch(`${base}/api/auth/icloud/connect`, {
    method: "POST",
    headers: { ...auth, "Content-Type": "application/json", Origin: base },
    body: JSON.stringify({ appleId: "a@b.com", appPassword: "abcd-efgh-ijkl", calendarUrl: "https://169.254.169.254/" })
  });
  check("iCloud connect rejects internal hosts", ssrf.status === 400);
} catch (error) {
  failures.push("smoke run");
  console.error(String(error));
} finally {
  // npx spawns `next start` as a child; kill the whole process group so no
  // orphaned server keeps the pipes (and this script) alive.
  try {
    process.kill(-server.pid, "SIGTERM");
  } catch {
    server.kill("SIGTERM");
  }
}

if (failures.length) {
  console.error(`\n${failures.length} smoke check(s) failed`);
  process.exit(1);
}
console.log("\nSmoke OK");
process.exit(0);
