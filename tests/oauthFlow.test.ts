import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { newPkce, safeOAuthError, sanitizeReturnTo } from "@/lib/auth/oauthFlow";

describe("sanitizeReturnTo", () => {
  it("allows plain relative paths", () => {
    expect(sanitizeReturnTo("/")).toBe("/");
    expect(sanitizeReturnTo("/settings?x=1")).toBe("/settings?x=1");
  });
  it.each(["//evil.com", "/\\evil.com", "https://evil.com", "javascript:alert(1)", "evil", "/a\nb", "/%0d", ""])("rejects %j", (value) => {
    const result = sanitizeReturnTo(value);
    expect(["/", "/%0d"]).toContain(result);
    expect(result).not.toMatch(/evil/);
  });
  it("handles null and overlong input", () => {
    expect(sanitizeReturnTo(null)).toBe("/");
    expect(sanitizeReturnTo(`/${"a".repeat(600)}`)).toBe("/");
  });
});

describe("PKCE", () => {
  it("challenge is the S256 of the verifier", () => {
    const { verifier, challenge } = newPkce();
    expect(verifier.length).toBeGreaterThanOrEqual(43);
    expect(challenge).toBe(createHash("sha256").update(verifier).digest("base64url"));
  });
});

describe("safeOAuthError", () => {
  it("never reflects arbitrary upstream text", () => {
    expect(safeOAuthError("access_denied")).toBe("access_denied");
    expect(safeOAuthError("<script>alert(1)</script>")).toBe("oauth_failed");
    expect(safeOAuthError(null)).toBe("oauth_failed");
  });
});
