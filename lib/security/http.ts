import { NextResponse } from "next/server";
import { ZodError, type ZodTypeAny, type z } from "zod";
import { UnsafeUrlError } from "@/lib/security/netGuard";
import { clientKey, rateLimit } from "@/lib/security/rateLimit";

export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string
  ) {
    super(message);
    this.name = "HttpError";
  }
}

/** Error whose message is safe to show to the end user (no upstream payloads or secrets). */
export class UserError extends HttpError {
  constructor(message: string) {
    super(400, message);
    this.name = "UserError";
  }
}

export const DEFAULT_FETCH_TIMEOUT_MS = 15_000;

/** fetch with a hard timeout. Never follows redirects automatically to a different host. */
export async function fetchWithTimeout(
  input: string | URL,
  init: RequestInit = {},
  timeoutMs = DEFAULT_FETCH_TIMEOUT_MS
): Promise<Response> {
  const signal = AbortSignal.timeout(timeoutMs);
  return fetch(input, { redirect: "error", ...init, signal });
}

/** Reads and parses a JSON body, rejecting anything larger than maxBytes. */
export async function readJsonLimited(request: Request, maxBytes: number): Promise<unknown> {
  const declared = Number(request.headers.get("content-length") ?? 0);
  if (declared > maxBytes) throw new HttpError(413, "Request body too large");
  const text = await request.text();
  if (Buffer.byteLength(text, "utf8") > maxBytes) throw new HttpError(413, "Request body too large");
  try {
    return JSON.parse(text);
  } catch {
    throw new HttpError(400, "Request body must be valid JSON");
  }
}

export async function parseBody<S extends ZodTypeAny>(request: Request, schema: S, maxBytes: number): Promise<z.infer<S>> {
  return schema.parse(await readJsonLimited(request, maxBytes));
}

/**
 * Same-origin check for state-changing requests (CSRF defence in depth on top of SameSite and JSON-only bodies).
 * Requests without Origin (non-browser clients) are allowed only when Sec-Fetch-Site is absent or same-origin/none.
 */
export function assertSameOrigin(request: Request): void {
  if (["GET", "HEAD", "OPTIONS"].includes(request.method)) return;
  const fetchSite = request.headers.get("sec-fetch-site");
  if (fetchSite && fetchSite !== "same-origin" && fetchSite !== "none") {
    throw new HttpError(403, "Cross-site request blocked");
  }
  const origin = request.headers.get("origin");
  if (origin) {
    const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
    let originHost: string;
    try {
      originHost = new URL(origin).host;
    } catch {
      throw new HttpError(403, "Invalid origin");
    }
    if (!host || originHost !== host) throw new HttpError(403, "Cross-origin request blocked");
  }
  const type = request.headers.get("content-type") ?? "";
  if (!type.toLowerCase().startsWith("application/json")) {
    throw new HttpError(415, "Content-Type must be application/json");
  }
}

export type GuardOptions = { name: string; limit: number; windowMs?: number };

/** Applies origin check and rate limit. Throws HttpError. */
export function guard(request: Request, options: GuardOptions): void {
  assertSameOrigin(request);
  const result = rateLimit(`${options.name}:${clientKey(request)}`, options.limit, options.windowMs ?? 60_000);
  if (!result.ok) {
    throw new HttpError(429, `Too many requests. Retry in ${result.retryAfterSeconds}s.`);
  }
}

/** Maps any thrown value to a safe JSON response without leaking upstream/provider details. */
export function errorResponse(error: unknown, fallback: string): NextResponse {
  if (error instanceof HttpError) {
    return NextResponse.json({ error: error.message }, { status: error.status });
  }
  if (error instanceof ZodError) {
    const first = error.issues[0];
    const where = first?.path.join(".") || "request";
    return NextResponse.json({ error: `Invalid ${where}: ${first?.message ?? "invalid value"}` }, { status: 400 });
  }
  if (error instanceof UnsafeUrlError) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }
  return NextResponse.json({ error: fallback }, { status: 400 });
}
