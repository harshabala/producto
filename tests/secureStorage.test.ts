import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { StoreDecryptionError, getSecrets, readEncryptedStore, writeEncryptedStore } from "@/lib/auth/secureStorage";

const original = { ...process.env };
let path: string;

beforeEach(() => {
  path = join(mkdtempSync(join(tmpdir(), "store-")), "s.enc");
  process.env.TOKEN_STORE_PATH = path;
  process.env.TOKEN_STORE_SECRET = "a".repeat(40);
  delete process.env.TOKEN_STORE_SECRET_PREVIOUS;
});
afterEach(() => {
  process.env = { ...original };
});

describe("secureStorage", () => {
  it("round-trips and does not store plaintext", async () => {
    writeEncryptedStore({ token: "super-secret-token" });
    const { readFileSync } = await import("node:fs");
    expect(readFileSync(path, "utf8")).not.toContain("super-secret-token");
    expect(readEncryptedStore({ token: "" })).toEqual({ token: "super-secret-token" });
  });

  it("returns the fallback when no store exists", () => {
    expect(readEncryptedStore({ x: 1 })).toEqual({ x: 1 });
  });

  it("refuses to silently reset when decryption fails (wrong key)", () => {
    writeEncryptedStore({ a: 1 });
    process.env.TOKEN_STORE_SECRET = "b".repeat(40);
    expect(() => readEncryptedStore({})).toThrow(StoreDecryptionError);
  });

  it("throws on a corrupt file instead of overwriting it", () => {
    writeFileSync(path, "not json");
    expect(() => readEncryptedStore({})).toThrow(StoreDecryptionError);
  });

  it("supports key rotation via TOKEN_STORE_SECRET_PREVIOUS and re-encrypts with the new key", () => {
    writeEncryptedStore({ a: 1 });
    const oldKey = process.env.TOKEN_STORE_SECRET!;
    process.env.TOKEN_STORE_SECRET = "c".repeat(40);
    process.env.TOKEN_STORE_SECRET_PREVIOUS = oldKey;
    expect(readEncryptedStore({})).toEqual({ a: 1 });
    // After rotation the old key is no longer needed.
    delete process.env.TOKEN_STORE_SECRET_PREVIOUS;
    expect(readEncryptedStore({})).toEqual({ a: 1 });
  });

  it("keeps a backup of the previous store on write", () => {
    writeEncryptedStore({ a: 1 });
    writeEncryptedStore({ a: 2 });
    expect(existsSync(`${path}.bak`)).toBe(true);
  });

  it("requires a strong secret in production", () => {
    process.env = { ...process.env, NODE_ENV: "production" } as NodeJS.ProcessEnv;
    delete process.env.TOKEN_STORE_SECRET;
    expect(() => getSecrets()).toThrow(/required/);
    process.env.TOKEN_STORE_SECRET = "short";
    expect(() => getSecrets()).toThrow(/at least/);
  });
});
