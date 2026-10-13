import { describe, expect, it } from "vitest";
import { redact } from "@/lib/log";
import { rateLimit, resetRateLimits } from "@/lib/security/rateLimit";

describe("rateLimit", () => {
  it("allows up to the limit then blocks until the window resets", () => {
    resetRateLimits();
    const t0 = 1_000_000;
    expect(rateLimit("k", 2, 1000, t0).ok).toBe(true);
    expect(rateLimit("k", 2, 1000, t0 + 1).ok).toBe(true);
    const blocked = rateLimit("k", 2, 1000, t0 + 2);
    expect(blocked.ok).toBe(false);
    expect(blocked.retryAfterSeconds).toBeGreaterThan(0);
    expect(rateLimit("k", 2, 1000, t0 + 1001).ok).toBe(true);
  });
  it("keys are independent", () => {
    resetRateLimits();
    expect(rateLimit("a", 1, 1000).ok).toBe(true);
    expect(rateLimit("b", 1, 1000).ok).toBe(true);
  });
});

describe("log redaction", () => {
  it("redacts tokens, credentials and event content", () => {
    const out = redact({ accessToken: "abc", apiKey: "k", title: "Doctor", nested: { password: "p", count: 3 }, provider: "google" }) as Record<string, unknown>;
    expect(JSON.stringify(out)).not.toMatch(/abc|Doctor|"p"/);
    expect(out.provider).toBe("google");
    expect((out.nested as Record<string, unknown>).count).toBe(3);
  });
});
