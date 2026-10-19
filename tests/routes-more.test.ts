import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearOAuthTokens, getOAuthTokens, setOAuthTokens } from "@/lib/auth/providerStore";
import { resetRateLimits } from "@/lib/security/rateLimit";
import { getPlan, resetRuntimeStore } from "@/lib/store/runtimeStore";

const fetchMock = vi.fn();
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

function req(path: string, init: { method?: string; body?: unknown; headers?: Record<string, string> } = {}): Request {
  return new Request(`http://localhost:3000${path}`, {
    method: init.method ?? "GET",
    headers: { "content-type": "application/json", host: "localhost:3000", origin: "http://localhost:3000", ...init.headers },
    body: init.body === undefined ? undefined : JSON.stringify(init.body)
  });
}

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
});

describe("/api/image/ingest", () => {
  it("falls back to a review draft at 11:00 in the user's timezone and stores the plan with it", async () => {
    fetchMock.mockRejectedValue(new Error("offline"));
    const { POST } = await import("@/app/api/image/ingest/route");
    const res = await POST(
      req("/api/image/ingest", {
        method: "POST",
        body: { imageBase64: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB", timezone: "Asia/Tokyo", providers: ["google"], llm: { provider: "ollama", enableOllamaFallback: false } }
      })
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.provider).toBe("heuristic");
    expect(body.drafts[0].startISO.slice(11, 16)).toBe("02:00"); // 11:00 JST
    expect(getPlan(body.planId)?.timezone).toBe("Asia/Tokyo");
  });

  it("rejects non-base64 payloads", async () => {
    const { POST } = await import("@/app/api/image/ingest/route");
    const res = await POST(
      req("/api/image/ingest", { method: "POST", body: { imageBase64: "<script>alert(1)</script>xxxx", timezone: "UTC", providers: ["google"], llm: { provider: "ollama", enableOllamaFallback: false } } })
    );
    expect(res.status).toBe(400);
  });
});

describe("/api/calendar/events and /api/calendars/list", () => {
  it("returns events only for connected providers", async () => {
    setOAuthTokens("google", { accessToken: "g", expiresAt: Date.now() + 3_600_000 });
    fetchMock.mockResolvedValue(json({ items: [{ id: "a", summary: "A", start: { dateTime: "2026-10-20T10:00:00Z" }, end: { dateTime: "2026-10-20T11:00:00Z" } }] }));
    const { GET } = await import("@/app/api/calendar/events/route");
    const res = await GET(req("/api/calendar/events?providers=google,outlook"));
    expect(res.status).toBe(200);
    expect((await res.json()).events.map((e: { id: string }) => e.id)).toEqual(["a"]);
    expect(fetchMock.mock.calls.every((call) => String(call[0]).includes("googleapis"))).toBe(true);
  });

  it("rejects unknown providers", async () => {
    const { GET } = await import("@/app/api/calendar/events/route");
    expect((await GET(req("/api/calendar/events?providers=yahoo"))).status).toBe(400);
  });

  it("lists calendars and picks the primary one as the default selection", async () => {
    setOAuthTokens("google", { accessToken: "g", expiresAt: Date.now() + 3_600_000 });
    fetchMock.mockResolvedValue(json({ items: [{ id: "work", summary: "Work", accessRole: "writer" }, { id: "me@x", summary: "Me", accessRole: "owner", primary: true }] }));
    const { GET } = await import("@/app/api/calendars/list/route");
    const res = await GET(req("/api/calendars/list?provider=google"));
    const body = await res.json();
    expect(body.calendars.map((c: { id: string }) => c.id)).toEqual(["me@x", "work"]);
    expect(body.selectedCalendarId).toBe("me@x"); // Google lists the primary calendar under its real id
  });

  it("refuses to list calendars of a disconnected provider", async () => {
    const { GET } = await import("@/app/api/calendars/list/route");
    const res = await GET(req("/api/calendars/list?provider=outlook"));
    expect(res.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("/api/auth/status", () => {
  it("reports connection state without tokens", async () => {
    setOAuthTokens("google", { accessToken: "super-secret-token", expiresAt: Date.now() + 3_600_000, accountLabel: "me@example.com" });
    const { GET } = await import("@/app/api/auth/status/route");
    const text = await (await GET()).text();
    expect(text).not.toContain("super-secret-token");
    const body = JSON.parse(text);
    expect(body.providers.google).toMatchObject({ connected: true, accountLabel: "me@example.com" });
    expect(body.providers.outlook.connected).toBe(false);
  });
});

describe("Outlook OAuth", () => {
  it("exchanges the code with PKCE and records the account label", async () => {
    const start = await (await import("@/app/api/auth/outlook/start/route")).GET(req("/api/auth/outlook/start"));
    const location = new URL(start.headers.get("location")!);
    expect(location.hostname).toBe("login.microsoftonline.com");
    expect(location.searchParams.get("scope")).toContain("Calendars.ReadWrite");
    const state = location.searchParams.get("state")!;
    const cookie = /producto_oauth_bind=([^;]+)/.exec(start.headers.get("set-cookie")!)![1];
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (String(url).includes("/oauth2/v2.0/token")) {
        expect(String(init?.body)).toContain("code_verifier=");
        return json({ access_token: "at", refresh_token: "rt", expires_in: 3600 });
      }
      return json({ displayName: "Me", userPrincipalName: "me@example.com" });
    });
    const { GET } = await import("@/app/api/auth/outlook/callback/route");
    const res = await GET(req(`/api/auth/outlook/callback?state=${state}&code=abc`, { headers: { cookie: `producto_oauth_bind=${cookie}` } }));
    expect(res.headers.get("location")).toContain("status=connected");
    expect(getOAuthTokens("outlook")).toMatchObject({ accessToken: "at", refreshToken: "rt" });
  });

  it("refreshes an expired token once and keeps the refresh token if none is returned", async () => {
    setOAuthTokens("outlook", { accessToken: "old", refreshToken: "rt", expiresAt: Date.now() - 1000 });
    fetchMock.mockResolvedValue(json({ access_token: "new", expires_in: 3600 }));
    const { getValidOutlookAccessToken } = await import("@/lib/auth/outlookAuth");
    const tokens = await Promise.all([getValidOutlookAccessToken(), getValidOutlookAccessToken()]);
    expect(tokens).toEqual(["new", "new"]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(getOAuthTokens("outlook")?.refreshToken).toBe("rt");
  });
});
