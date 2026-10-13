import { z } from "zod";
import { llmUrlPolicy, validateUrlShape } from "@/lib/security/netGuard";

export const providerEnum = z.enum(["google", "outlook", "icloud"]);

export const MAX_JSON_BODY = 64 * 1024;
export const MAX_IMAGE_BODY = 12 * 1024 * 1024;
export const MAX_PROMPT_CHARS = 4000;

const llmUrl = z
  .string()
  .max(512)
  .optional()
  .refine(
    (value) => {
      if (!value) return true;
      try {
        validateUrlShape(value, llmUrlPolicy());
        return true;
      } catch {
        return false;
      }
    },
    { message: "URL is not allowed (https required; private hosts only when LLM_ALLOW_PRIVATE_HOSTS=true)" }
  );

export const llmConfigSchema = z.object({
  provider: z.enum(["openai", "gemini", "openai_compatible", "ollama"]),
  apiKey: z.string().max(512).optional(),
  model: z.string().max(128).regex(/^[A-Za-z0-9._:\-\/]+$/).optional(),
  baseUrl: llmUrl,
  ollamaBaseUrl: llmUrl,
  ollamaModel: z.string().max(128).regex(/^[A-Za-z0-9._:\-\/]+$/).optional(),
  enableOllamaFallback: z.boolean()
});

/** Context events supplied by the client are untrusted: only these bounded fields are accepted. */
export const contextEventSchema = z.object({
  id: z.string().max(256),
  title: z.string().max(200),
  description: z.string().max(500).optional(),
  location: z.string().max(200).optional(),
  startISO: z.string().max(40),
  endISO: z.string().max(40),
  allDay: z.boolean().optional(),
  provider: providerEnum
});

/** Valid IANA timezone, bounded (also keeps it safe to embed in the LLM prompt). */
export const timezoneSchema = z
  .string()
  .min(1)
  .max(64)
  .regex(/^[A-Za-z0-9_+\-\/]+$/)
  .refine((tz) => {
    try {
      new Intl.DateTimeFormat("en-US", { timeZone: tz });
      return true;
    } catch {
      return false;
    }
  }, "Unknown timezone");
