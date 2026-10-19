import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetRateLimits } from "@/lib/security/rateLimit";
import { resetRuntimeStore, putPlan } from "@/lib/store/runtimeStore";
import { clearOAuthTokens, setOAuthTokens, setICloudCredentials, clearICloudCredentials } from "@/lib/auth/providerStore";

const fetchMock = vi.fn();

function req(path: string, init: { method?: string; body?: unknown; headers?: Record<string, string> } = {}): Request {
  return new Request(`http://localhost:3000${path}`, {
    method: init.method ?? "POST",
    headers: { "content-type": "application/json", host: "localhost:3000", origin: "http://localhost:3000", ...init.headers },
    body: init.body === undefined ? undefined : JSON.stringify(init.body)
  });
}

const llm = { provider: "ollama", enableOllamaFallback: false } as const;
const soon = () => new Date(Date.now() + 86_400_000).toISOString();
const soonEnd = () => new Date(Date.now() + 86_400_000 + 3_600_000).toISOString();

beforeEach(() => {
  resetRateLimits();
  resetRuntimeStore();
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  vi.unstubAllGlobals();
  clearOAuthTokens("google");
  clearOAuthTokens("outlook");
  clearICloudCredentials();
});

describe("/api/chat/plan", () => {
  it("returns a plan for review and never calls a calendar provider", async () => {
    // LLM unreachable -> heuristic fallback; any fetch is a failure of the test premise.
    fetchMock.mockRejectedValue(new Error("offline"));
    const { POST } = await import("@/app/api/chat/plan/route");
    const res = await POST(req("/api/chat/plan", { body: { prompt: "gym for 3 days", timezone: "UTC", providers: ["google"], llm } }));
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.planId).toMatch(/[0-9a-f-]{36}/);
    expect(json.drafts.length).toBeGreaterThan(0);
    for (const call of fetchMock.mock.calls) {
      expect(String(call[0])).not.toMatch(/googleapis|graph\.microsoft|icloud/);
    }
  });

  it("rejects cross-site requests, wrong content type, oversize prompts and bad timezones", async () => {
    const { POST } = await import("@/app/api/chat/plan/route");
    const body = { prompt: "x", timezone: "UTC", providers: ["google"], llm };
    expect((await POST(req("/api/chat/plan", { body, headers: { origin: "https://evil.example" } }))).status).toBe(403);
    expect((await POST(req("/api/chat/plan", { body, headers: { "sec-fetch-site": "cross-site" } }))).status).toBe(403);
    expect((await POST(req("/api/chat/plan", { body, headers: { "content-type": "text/plain" } }))).status).toBe(415);
    expect((await POST(req("/api/chat/plan", { body: { ...body, prompt: "x".repeat(5000) } }))).status).toBe(400);
    expect((await POST(req("/api/chat/plan", { body: { ...body, timezone: "Not/AZone" } }))).status).toBe(400);
  });

  it("rejects SSRF-style LLM base URLs", async () => {
    const { POST } = await import("@/app/api/chat/plan/route");
    const body = { prompt: "x", timezone: "UTC", providers: ["google"], llm: { provider: "openai_compatible", baseUrl: "http://169.254.169.254/latest", apiKey: "k", enableOllamaFallback: false } };
    const prev = process.env.LLM_ALLOW_PRIVATE_HOSTS;
    process.env.LLM_ALLOW_PRIVATE_HOSTS = "false";
    const res = await POST(req("/api/chat/plan", { body }));
    process.env.LLM_ALLOW_PRIVATE_HOSTS = prev;
    expect(res.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rate limits repeated requests", async () => {
    fetchMock.mockRejectedValue(new Error("offline"));
    const { POST } = await import("@/app/api/chat/plan/route");
    const body = { prompt: "x", timezone: "UTC", providers: ["google"], llm };
    let last = 200;
    for (let i = 0; i < 25; i++) last = (await POST(req("/api/chat/plan", { body }))).status;
    expect(last).toBe(429);
  });
});

describe("/api/chat/confirm", () => {
  const draft = { title: "Run", startISO: soon(), endISO: soonEnd(), providerTargets: ["google" as const] };

  it("requires explicit confirmation and a valid plan id", async () => {
    const { POST } = await import("@/app/api/chat/confirm/route");
    const plan = putPlan("s", [draft]);
    expect((await POST(req("/api/chat/confirm", { body: { planId: plan.id, providers: ["google"] } }))).status).toBe(400);
    expect((await POST(req("/api/chat/confirm", { body: { planId: plan.id, confirmed: false, providers: ["google"] } }))).status).toBe(400);
    expect((await POST(req("/api/chat/confirm", { body: { planId: crypto.randomUUID(), confirmed: true, providers: ["google"] } }))).status).toBe(404);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("creates events once; a replay is rejected", async () => {
    setOAuthTokens("google", { accessToken: "t", refreshToken: "r", expiresAt: Date.now() + 3_600_000 });
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (String(url).includes("/events") && init?.method === "POST") {
        return new Response(JSON.stringify({ id: "ev1", summary: "Run", start: { dateTime: draft.startISO }, end: { dateTime: draft.endISO } }), { status: 200 });
      }
      return new Response(JSON.stringify({ items: [] }), { status: 200 });
    });
    const { POST } = await import("@/app/api/chat/confirm/route");
    const plan = putPlan("s", [draft]);
    const body = { planId: plan.id, confirmed: true, providers: ["google"] };
    const first = await POST(req("/api/chat/confirm", { body }));
    expect(first.status).toBe(200);
    expect((await first.json()).created).toBe(1);
    const posts = fetchMock.mock.calls.filter((c) => (c[1] as RequestInit | undefined)?.method === "POST").length;
    expect(posts).toBe(1);
    const replay = await POST(req("/api/chat/confirm", { body }));
    expect(replay.status).toBe(404);
  });

  it("on a partial failure keeps what was created, reports 207 and consumes the plan", async () => {
    setOAuthTokens("google", { accessToken: "t", refreshToken: "r", expiresAt: Date.now() + 3_600_000 });
    setOAuthTokens("outlook", { accessToken: "t", refreshToken: "r", expiresAt: Date.now() + 3_600_000 });
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      const isPost = init?.method === "POST";
      if (String(url).includes("googleapis")) {
        return isPost
          ? new Response(JSON.stringify({ id: "g1", summary: "Run", start: { dateTime: draft.startISO }, end: { dateTime: draft.endISO } }), { status: 200 })
          : new Response(JSON.stringify({ items: [] }), { status: 200 });
      }
      return isPost ? new Response("{}", { status: 503 }) : new Response(JSON.stringify({ value: [] }), { status: 200 });
    });
    const { POST } = await import("@/app/api/chat/confirm/route");
    const plan = putPlan("s", [{ ...draft, providerTargets: ["google", "outlook"] }]);
    const body = { planId: plan.id, confirmed: true, providers: ["google", "outlook"] };
    const res = await POST(req("/api/chat/confirm", { body }));
    expect(res.status).toBe(207);
    const json = await res.json();
    expect(json.created).toBe(1);
    expect(json.failures).toEqual([{ provider: "outlook", created: 0 }]);
    expect(json.summary).toMatch(/Outlook.*failed/);
    expect((await POST(req("/api/chat/confirm", { body }))).status).toBe(404);
  });

  it("when nothing could be created the plan stays retryable", async () => {
    setOAuthTokens("google", { accessToken: "t", refreshToken: "r", expiresAt: Date.now() + 3_600_000 });
    fetchMock.mockImplementation(async (_url: string, init?: RequestInit) =>
      init?.method === "POST" ? new Response("{}", { status: 500 }) : new Response(JSON.stringify({ items: [] }), { status: 200 })
    );
    const { POST } = await import("@/app/api/chat/confirm/route");
    const plan = putPlan("s", [draft]);
    const res = await POST(req("/api/chat/confirm", { body: { planId: plan.id, confirmed: true, providers: ["google"] } }));
    expect(res.status).toBe(502);
    const { getPlan } = await import("@/lib/store/runtimeStore");
    expect(getPlan(plan.id)?.claimed).toBe(false);
  });

  it("reports conflicts with 409 and keeps the plan retryable", async () => {
    setOAuthTokens("google", { accessToken: "t", refreshToken: "r", expiresAt: Date.now() + 3_600_000 });
    fetchMock.mockImplementation(async () =>
      new Response(JSON.stringify({ items: [{ id: "x", summary: "Busy", start: { dateTime: draft.startISO }, end: { dateTime: draft.endISO } }] }), { status: 200 })
    );
    const { POST } = await import("@/app/api/chat/confirm/route");
    const plan = putPlan("s", [draft]);
    const res = await POST(req("/api/chat/confirm", { body: { planId: plan.id, confirmed: true, providers: ["google"] } }));
    expect(res.status).toBe(409);
    expect((await res.json()).conflicts).toHaveLength(1);
    const { getPlan } = await import("@/lib/store/runtimeStore");
    expect(getPlan(plan.id)?.claimed).toBe(false);
  });
});

describe("/api/auth/icloud/connect", () => {
  it("never sends credentials to non-iCloud or internal hosts", async () => {
    const { POST } = await import("@/app/api/auth/icloud/connect/route");
    for (const calendarUrl of ["https://evil.example/cal/", "https://169.254.169.254/", "http://caldav.icloud.com/x/", "https://localhost/"]) {
      const res = await POST(req("/api/auth/icloud/connect", { body: { appleId: "a@b.com", appPassword: "abcd-efgh-ijkl-mnop", calendarUrl } }));
      expect(res.status).toBe(400);
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("/api/calendars/select", () => {
  it("rejects iCloud calendar ids that point outside iCloud", async () => {
    setICloudCredentials({ appleId: "a@b.com", appPassword: "pw-pw-pw-pw", calendarUrl: "https://caldav.icloud.com/1/calendars/home/" });
    const { POST } = await import("@/app/api/calendars/select/route");
    const res = await POST(req("/api/calendars/select", { body: { provider: "icloud", calendarId: "https://evil.example/x/" } }));
    expect(res.status).toBe(400);
  });
});

describe("OAuth routes", () => {
  it("start redirects with state, PKCE S256 challenge, minimal scopes and a binding cookie", async () => {
    const { GET } = await import("@/app/api/auth/google/start/route");
    const res = await GET(req("/api/auth/google/start?returnTo=//evil.com", { method: "GET" }));
    expect(res.status).toBe(307);
    const location = new URL(res.headers.get("location")!);
    expect(location.hostname).toBe("accounts.google.com");
    expect(location.searchParams.get("code_challenge_method")).toBe("S256");
    expect(location.searchParams.get("code_challenge")).toBeTruthy();
    expect(location.searchParams.get("state")).toBeTruthy();
    const scope = location.searchParams.get("scope")!;
    expect(scope).toContain("calendar.events");
    expect(scope).not.toMatch(/auth\/calendar(\s|$)/);
    expect(scope).not.toContain("profile");
    const cookie = res.headers.get("set-cookie")!;
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=lax/i);
  });

  it("callback without the browser-binding cookie is rejected and no token exchange happens", async () => {
    const start = await (await import("@/app/api/auth/google/start/route")).GET(req("/api/auth/google/start", { method: "GET" }));
    const state = new URL(start.headers.get("location")!).searchParams.get("state")!;
    const { GET } = await import("@/app/api/auth/google/callback/route");
    const res = await GET(req(`/api/auth/google/callback?state=${state}&code=abc`, { method: "GET" }));
    expect(res.headers.get("location")).toContain("invalid_state");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("callback with matching cookie exchanges the code with the PKCE verifier, and state is single use", async () => {
    const start = await (await import("@/app/api/auth/google/start/route")).GET(req("/api/auth/google/start", { method: "GET" }));
    const state = new URL(start.headers.get("location")!).searchParams.get("state")!;
    const cookie = /producto_oauth_bind=([^;]+)/.exec(start.headers.get("set-cookie")!)![1];
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (String(url).includes("oauth2.googleapis.com/token")) {
        expect(String(init?.body)).toContain("code_verifier=");
        return new Response(JSON.stringify({ access_token: "at", refresh_token: "rt", expires_in: 3600 }), { status: 200 });
      }
      return new Response(JSON.stringify({ email: "u@example.com" }), { status: 200 });
    });
    const { GET } = await import("@/app/api/auth/google/callback/route");
    const call = () => GET(req(`/api/auth/google/callback?state=${state}&code=abc`, { method: "GET", headers: { cookie: `producto_oauth_bind=${cookie}` } }));
    const ok = await call();
    expect(ok.headers.get("location")).toContain("status=connected");
    const replay = await call();
    expect(replay.headers.get("location")).toContain("invalid_state");
  });

  it("does not reflect provider error text into the redirect", async () => {
    const start = await (await import("@/app/api/auth/outlook/start/route")).GET(req("/api/auth/outlook/start", { method: "GET" }));
    const state = new URL(start.headers.get("location")!).searchParams.get("state")!;
    const cookie = /producto_oauth_bind=([^;]+)/.exec(start.headers.get("set-cookie")!)![1];
    const { GET } = await import("@/app/api/auth/outlook/callback/route");
    const res = await GET(req(`/api/auth/outlook/callback?state=${state}&error=%3Cscript%3E`, { method: "GET", headers: { cookie: `producto_oauth_bind=${cookie}` } }));
    const location = res.headers.get("location")!;
    expect(location).not.toContain("script");
    expect(location).toContain("oauth_failed");
  });
});

describe("/api/auth/disconnect", () => {
  it("revokes the Google token upstream and clears local tokens", async () => {
    setOAuthTokens("google", { accessToken: "at", refreshToken: "rt", expiresAt: Date.now() + 10_000_000 });
    fetchMock.mockResolvedValue(new Response("{}", { status: 200 }));
    const { POST } = await import("@/app/api/auth/disconnect/route");
    const res = await POST(req("/api/auth/disconnect", { body: { provider: "google" } }));
    expect(res.status).toBe(200);
    expect((await res.json()).upstreamRevoked).toBe(true);
    expect(String(fetchMock.mock.calls[0][0])).toContain("oauth2.googleapis.com/revoke");
    const { getOAuthTokens } = await import("@/lib/auth/providerStore");
    expect(getOAuthTokens("google")).toBeNull();
  });

  it("still clears local tokens when revocation fails", async () => {
    setOAuthTokens("google", { accessToken: "at", expiresAt: Date.now() + 10_000_000 });
    fetchMock.mockRejectedValue(new Error("network"));
    const { POST } = await import("@/app/api/auth/disconnect/route");
    const res = await POST(req("/api/auth/disconnect", { body: { provider: "google" } }));
    expect(res.status).toBe(200);
    const { getOAuthTokens } = await import("@/lib/auth/providerStore");
    expect(getOAuthTokens("google")).toBeNull();
  });
});

describe("token refresh", () => {
  it("de-duplicates concurrent refreshes", async () => {
    setOAuthTokens("google", { accessToken: "old", refreshToken: "rt", expiresAt: Date.now() - 1000 });
    fetchMock.mockImplementation(async () => new Response(JSON.stringify({ access_token: "new", expires_in: 3600 }), { status: 200 }));
    const { getValidGoogleAccessToken } = await import("@/lib/auth/googleAuth");
    const [a, b, c] = await Promise.all([getValidGoogleAccessToken(), getValidGoogleAccessToken(), getValidGoogleAccessToken()]);
    expect([a, b, c]).toEqual(["new", "new", "new"]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe("/api/health", () => {
  it("reports status without leaking secrets", async () => {
    const { GET } = await import("@/app/api/health/route");
    const res = await GET();
    const text = JSON.stringify(await res.json());
    expect(text).not.toContain(process.env.TOKEN_STORE_SECRET!);
    expect(text).toContain("status");
  });
});
