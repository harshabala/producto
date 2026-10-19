import { describe, expect, it, vi } from "vitest";

// `next dev` gives each route its own copy of a module. In-memory state (pending plans, OAuth state,
// rate limits, the decrypted store cache) must still be one per process, or plan -> confirm and OAuth break.
describe("process-wide in-memory state", () => {
  it("is shared between separately loaded copies of the modules", async () => {
    const storeA = await import("@/lib/store/runtimeStore");
    const authA = await import("@/lib/auth/providerStore");
    const limitA = await import("@/lib/security/rateLimit");
    const plan = storeA.putPlan("s", [], "UTC");
    authA.putOAuthState("state-1", { provider: "google", returnTo: "/", createdAt: Date.now() });
    authA.setOAuthTokens("google", { accessToken: "a", expiresAt: Date.now() + 60_000 });
    limitA.resetRateLimits();
    limitA.rateLimit("k", 1, 60_000);

    vi.resetModules();
    const storeB = await import("@/lib/store/runtimeStore");
    const authB = await import("@/lib/auth/providerStore");
    const limitB = await import("@/lib/security/rateLimit");
    expect(storeB).not.toBe(storeA);
    expect(storeB.getPlan(plan.id)?.id).toBe(plan.id);
    expect(authB.consumeOAuthState("state-1")?.provider).toBe("google");
    expect(authB.getOAuthTokens("google")?.accessToken).toBe("a");
    expect(limitB.rateLimit("k", 1, 60_000).ok).toBe(false);

    authB.clearOAuthTokens("google");
    storeB.resetRuntimeStore();
    limitB.resetRateLimits();
  });
});
