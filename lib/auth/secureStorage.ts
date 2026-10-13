import { createCipheriv, createDecipheriv, createHash, randomBytes, scryptSync } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { log } from "@/lib/log";

type EncryptedEnvelope = {
  version: 1 | 2;
  /** Key id (first 8 hex of sha256(secret)); lets a reader pick the right key during rotation. */
  kid?: string;
  salt: string;
  iv: string;
  tag: string;
  ciphertext: string;
};

export class StoreDecryptionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "StoreDecryptionError";
  }
}

const DEV_DEFAULT_SECRET = "producto-dev-secret-change-me";
const MIN_SECRET_LENGTH = 32;

function storePath(): string {
  return process.env.TOKEN_STORE_PATH || `${process.cwd()}/.producto/auth-store.enc`;
}

/**
 * Current key first, then previous keys (TOKEN_STORE_SECRET_PREVIOUS, comma separated) for rotation.
 * In production the secret is mandatory and must be at least 32 characters.
 * Outside production a missing secret falls back to a development default (and logs a warning once).
 */
export function getSecrets(): string[] {
  const current = process.env.TOKEN_STORE_SECRET;
  const previous = (process.env.TOKEN_STORE_SECRET_PREVIOUS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (!current) {
    if (process.env.NODE_ENV === "production") {
      throw new Error("TOKEN_STORE_SECRET is required in production");
    }
    warnDevSecret();
    return [DEV_DEFAULT_SECRET, ...previous];
  }
  if (process.env.NODE_ENV === "production" && current.length < MIN_SECRET_LENGTH) {
    throw new Error(`TOKEN_STORE_SECRET must be at least ${MIN_SECRET_LENGTH} characters in production`);
  }
  return [current, ...previous];
}

let warned = false;
function warnDevSecret(): void {
  if (warned) return;
  warned = true;
  log.warn("TOKEN_STORE_SECRET not set; using insecure development default");
}

export function keyId(secret: string): string {
  return createHash("sha256").update(secret).digest("hex").slice(0, 8);
}

function deriveKey(secret: string, salt: Buffer): Buffer {
  return scryptSync(secret, salt, 32);
}

function tryDecrypt(envelope: EncryptedEnvelope, secret: string): string | null {
  try {
    const key = deriveKey(secret, Buffer.from(envelope.salt, "base64"));
    const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(envelope.iv, "base64"));
    decipher.setAuthTag(Buffer.from(envelope.tag, "base64"));
    return Buffer.concat([decipher.update(Buffer.from(envelope.ciphertext, "base64")), decipher.final()]).toString("utf8");
  } catch {
    return null;
  }
}

export function encryptValue<T>(value: T, secret: string): EncryptedEnvelope {
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", deriveKey(secret, salt), iv);
  const ciphertext = Buffer.concat([cipher.update(Buffer.from(JSON.stringify(value), "utf8")), cipher.final()]);
  return {
    version: 2,
    kid: keyId(secret),
    salt: salt.toString("base64"),
    iv: iv.toString("base64"),
    tag: cipher.getAuthTag().toString("base64"),
    ciphertext: ciphertext.toString("base64")
  };
}

export function decryptEnvelope<T>(envelope: EncryptedEnvelope, secrets: string[]): { value: T; usedPrevious: boolean } {
  const ordered = envelope.kid
    ? [...secrets].sort((a, b) => Number(keyId(b) === envelope.kid) - Number(keyId(a) === envelope.kid))
    : secrets;
  for (const secret of ordered) {
    const plain = tryDecrypt(envelope, secret);
    if (plain !== null) {
      return { value: JSON.parse(plain) as T, usedPrevious: secret !== secrets[0] };
    }
  }
  throw new StoreDecryptionError("Auth store could not be decrypted with the configured key(s)");
}

/**
 * Reads the store. Missing file returns the fallback. A present-but-undecryptable or corrupt file
 * throws StoreDecryptionError instead of silently resetting (which would then overwrite the data).
 * When decrypted with a previous key, the store is re-encrypted with the current key.
 */
export function readEncryptedStore<T>(fallback: T): T {
  const path = storePath();
  if (!existsSync(path)) return fallback;

  let envelope: EncryptedEnvelope;
  try {
    envelope = JSON.parse(readFileSync(path, "utf8")) as EncryptedEnvelope;
  } catch {
    throw new StoreDecryptionError("Auth store file is corrupt");
  }
  const secrets = getSecrets();
  const { value, usedPrevious } = decryptEnvelope<T>(envelope, secrets);
  if (usedPrevious || envelope.version !== 2) {
    writeEncryptedStore(value);
    log.info("auth store re-encrypted with current key", { kid: keyId(secrets[0]) });
  }
  return value;
}

export function writeEncryptedStore<T>(value: T): void {
  const path = storePath();
  const directory = dirname(path);
  if (!existsSync(directory)) mkdirSync(directory, { recursive: true, mode: 0o700 });
  const envelope = encryptValue(value, getSecrets()[0]);
  const tmpPath = `${path}.tmp`;
  writeFileSync(tmpPath, JSON.stringify(envelope), { encoding: "utf8", mode: 0o600 });
  if (existsSync(path)) copyFileSync(path, `${path}.bak`);
  renameSync(tmpPath, path);
}
