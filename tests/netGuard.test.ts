import { describe, expect, it } from "vitest";
import { assertSafeOutboundUrl, icloudUrlPolicy, isPrivateAddress, validateUrlShape } from "@/lib/security/netGuard";

describe("isPrivateAddress", () => {
  it.each(["127.0.0.1", "10.1.2.3", "172.16.0.1", "172.31.255.255", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "::1", "fc00::1", "fe80::1", "::ffff:127.0.0.1", "::ffff:7f00:1"])(
    "blocks %s",
    (address) => expect(isPrivateAddress(address)).toBe(true)
  );
  it.each(["8.8.8.8", "17.253.1.1", "172.32.0.1", "2606:4700:4700::1111"])("allows %s", (address) =>
    expect(isPrivateAddress(address)).toBe(false)
  );
});

describe("validateUrlShape", () => {
  it("rejects non-https, credentials, localhost and obfuscated IPs", () => {
    expect(() => validateUrlShape("http://example.com")).toThrow();
    expect(() => validateUrlShape("https://user:pw@example.com")).toThrow();
    expect(() => validateUrlShape("https://localhost/x")).toThrow();
    expect(() => validateUrlShape("https://2130706433/")).toThrow(); // decimal 127.0.0.1
    expect(() => validateUrlShape("https://0x7f.0.0.1/")).toThrow();
    expect(() => validateUrlShape("https://[::1]/")).toThrow();
    expect(() => validateUrlShape("https://metadata.internal/")).toThrow();
    expect(() => validateUrlShape("not a url")).toThrow();
  });
  it("allows private hosts only when the policy says so", () => {
    expect(validateUrlShape("http://localhost:11434", { allowHttp: true, allowPrivate: true }).hostname).toBe("localhost");
  });
});

describe("iCloud host allowlist", () => {
  it("accepts icloud.com hosts and rejects lookalikes and internal hosts", async () => {
    const policy = icloudUrlPolicy();
    await expect(assertSafeOutboundUrl("https://caldav.icloud.com/123/calendars/home/", { ...policy, resolveDns: false })).resolves.toBeInstanceOf(URL);
    await expect(assertSafeOutboundUrl("https://p12-caldav.icloud.com/x/", { ...policy, resolveDns: false })).resolves.toBeInstanceOf(URL);
    await expect(assertSafeOutboundUrl("https://icloud.com.evil.example/", policy)).rejects.toThrow();
    await expect(assertSafeOutboundUrl("https://evil-icloud.com/", policy)).rejects.toThrow();
    await expect(assertSafeOutboundUrl("https://169.254.169.254/latest", policy)).rejects.toThrow();
  });
});
