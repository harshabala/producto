import { describe, expect, it } from "vitest";
import { validateEnv } from "@/lib/env";

describe("validateEnv", () => {
  it("accepts a minimal development environment with warnings", () => {
    const r = validateEnv({ NODE_ENV: "development" });
    expect(r.ok).toBe(true);
    expect(r.warnings.length).toBeGreaterThan(0);
  });
  it("fails closed in production without secrets, access token or base URL", () => {
    const r = validateEnv({ NODE_ENV: "production" });
    expect(r.ok).toBe(false);
    expect(r.errors.join(" ")).toMatch(/TOKEN_STORE_SECRET/);
    expect(r.errors.join(" ")).toMatch(/APP_ACCESS_TOKEN/);
    expect(r.errors.join(" ")).toMatch(/APP_BASE_URL/);
  });
  it("accepts a complete production configuration", () => {
    const r = validateEnv({
      NODE_ENV: "production",
      TOKEN_STORE_SECRET: "s".repeat(40),
      APP_ACCESS_TOKEN: "t".repeat(24),
      APP_BASE_URL: "https://cal.example.com",
      GOOGLE_CLIENT_ID: "id",
      GOOGLE_CLIENT_SECRET: "secret"
    });
    expect(r.ok).toBe(true);
  });
  it("requires client id and secret together", () => {
    expect(validateEnv({ NODE_ENV: "development", GOOGLE_CLIENT_ID: "x" }).ok).toBe(false);
  });
  it("never echoes secret values in messages", () => {
    const r = validateEnv({ NODE_ENV: "production", TOKEN_STORE_SECRET: "shortsecret" });
    expect(JSON.stringify(r)).not.toContain("shortsecret");
  });
});
