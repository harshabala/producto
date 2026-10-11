import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

type EncryptedEnvelope = {
  version: 1;
  salt: string;
  iv: string;
  tag: string;
  ciphertext: string;
};

const STORE_PATH = process.env.TOKEN_STORE_PATH ?? `${process.cwd()}/.producto/auth-store.enc`;

function getSecret(): string {
  return process.env.TOKEN_STORE_SECRET ?? "producto-dev-secret-change-me";
}

function base64Encode(buffer: Buffer): string {
  return buffer.toString("base64");
}

function base64Decode(value: string): Buffer {
  return Buffer.from(value, "base64");
}

function deriveKey(secret: string, salt: Buffer): Buffer {
  return scryptSync(secret, salt, 32);
}

export function readEncryptedStore<T>(fallback: T): T {
  if (!existsSync(STORE_PATH)) {
    return fallback;
  }

  try {
    const serialized = readFileSync(STORE_PATH, "utf8");
    const envelope = JSON.parse(serialized) as EncryptedEnvelope;

    const salt = base64Decode(envelope.salt);
    const iv = base64Decode(envelope.iv);
    const tag = base64Decode(envelope.tag);
    const ciphertext = base64Decode(envelope.ciphertext);

    const key = deriveKey(getSecret(), salt);
    const decipher = createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAuthTag(tag);

    const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
    return JSON.parse(decrypted) as T;
  } catch {
    return fallback;
  }
}

export function writeEncryptedStore<T>(value: T): void {
  const directory = dirname(STORE_PATH);
  if (!existsSync(directory)) {
    mkdirSync(directory, { recursive: true });
  }

  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const key = deriveKey(getSecret(), salt);

  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const plaintext = Buffer.from(JSON.stringify(value), "utf8");
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();

  const envelope: EncryptedEnvelope = {
    version: 1,
    salt: base64Encode(salt),
    iv: base64Encode(iv),
    tag: base64Encode(tag),
    ciphertext: base64Encode(ciphertext)
  };

  const tmpPath = `${STORE_PATH}.tmp`;
  writeFileSync(tmpPath, JSON.stringify(envelope), "utf8");
  renameSync(tmpPath, STORE_PATH);
}
