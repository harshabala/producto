import { describe, expect, it } from "vitest";

describe("test harness", () => {
  it("resolves the @ alias", async () => {
    const mod = await import("@/lib/constants");
    expect(mod.PROVIDER_LABELS.google).toBe("Google Calendar");
  });
});
