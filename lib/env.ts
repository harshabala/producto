import { z } from "zod";

const optionalUrl = z.string().url().optional().or(z.literal(""));

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  APP_BASE_URL: optionalUrl,
  GOOGLE_CLIENT_ID: z.string().optional(),
  GOOGLE_CLIENT_SECRET: z.string().optional(),
  GOOGLE_REDIRECT_URI: optionalUrl,
  OUTLOOK_CLIENT_ID: z.string().optional(),
  OUTLOOK_CLIENT_SECRET: z.string().optional(),
  OUTLOOK_REDIRECT_URI: optionalUrl,
  TOKEN_STORE_SECRET: z.string().optional(),
  TOKEN_STORE_SECRET_PREVIOUS: z.string().optional(),
  TOKEN_STORE_PATH: z.string().optional(),
  APP_ACCESS_TOKEN: z.string().optional(),
  ALLOW_UNAUTHENTICATED: z.enum(["true", "false"]).optional(),
  LLM_ALLOW_PRIVATE_HOSTS: z.enum(["true", "false"]).optional(),
  OLLAMA_BASE_URL: optionalUrl,
  ICLOUD_CALDAV_ALLOWED_HOSTS: z.string().optional(),
  LOG_LEVEL: z.enum(["debug", "info", "warn", "error"]).optional()
});

export type EnvReport = { ok: boolean; errors: string[]; warnings: string[] };

/** Pure validation of an env map (no side effects, never returns secret values). */
export function validateEnv(env: Record<string, string | undefined> = process.env): EnvReport {
  const errors: string[] = [];
  const warnings: string[] = [];

  const parsed = schema.safeParse(env);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) errors.push(`${issue.path.join(".")}: ${issue.message}`);
  }

  const production = env.NODE_ENV === "production";

  if (production) {
    if (!env.TOKEN_STORE_SECRET) errors.push("TOKEN_STORE_SECRET is required in production");
    else if (env.TOKEN_STORE_SECRET.length < 32) errors.push("TOKEN_STORE_SECRET must be at least 32 characters in production");
    if (!env.APP_ACCESS_TOKEN && env.ALLOW_UNAUTHENTICATED !== "true") {
      errors.push("APP_ACCESS_TOKEN is required in production (or set ALLOW_UNAUTHENTICATED=true behind your own authenticating proxy)");
    }
    if (env.APP_ACCESS_TOKEN && env.APP_ACCESS_TOKEN.length < 16) errors.push("APP_ACCESS_TOKEN must be at least 16 characters");
    if (!env.APP_BASE_URL) errors.push("APP_BASE_URL is required in production");
    else if (!env.APP_BASE_URL.startsWith("https://")) warnings.push("APP_BASE_URL is not https");
  } else if (!env.TOKEN_STORE_SECRET) {
    warnings.push("TOKEN_STORE_SECRET not set: insecure development default in use");
  }

  if (Boolean(env.GOOGLE_CLIENT_ID) !== Boolean(env.GOOGLE_CLIENT_SECRET)) {
    errors.push("GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET must be set together");
  }
  if (Boolean(env.OUTLOOK_CLIENT_ID) !== Boolean(env.OUTLOOK_CLIENT_SECRET)) {
    errors.push("OUTLOOK_CLIENT_ID and OUTLOOK_CLIENT_SECRET must be set together");
  }
  if (!env.GOOGLE_CLIENT_ID && !env.OUTLOOK_CLIENT_ID) {
    warnings.push("No OAuth providers configured; only iCloud (CalDAV) can be connected");
  }
  if (production && env.LLM_ALLOW_PRIVATE_HOSTS === "true") {
    warnings.push("LLM_ALLOW_PRIVATE_HOSTS=true in production allows server-side requests to private networks");
  }

  return { ok: errors.length === 0, errors, warnings };
}
