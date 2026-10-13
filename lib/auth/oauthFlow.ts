import { createHash, randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { buildAuthErrorRedirect } from "@/lib/auth/redirect";
import type { OAuthProvider, OAuthState } from "@/lib/auth/providerStore";

export const OAUTH_COOKIE = "producto_oauth_bind";

export function sha256Hex(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

export function base64Url(buffer: Buffer): string {
  return buffer.toString("base64url");
}

export function newPkce(): { verifier: string; challenge: string } {
  const verifier = base64Url(randomBytes(32));
  return { verifier, challenge: base64Url(createHash("sha256").update(verifier).digest()) };
}

export function newBinding(): { value: string; hash: string } {
  const value = base64Url(randomBytes(24));
  return { value, hash: sha256Hex(value) };
}

export function readCookie(request: Request, name: string): string | undefined {
  const header = request.headers.get("cookie") ?? "";
  for (const part of header.split(";")) {
    const [k, ...rest] = part.trim().split("=");
    if (k === name) return rest.join("=");
  }
  return undefined;
}

export function setBindingCookie(response: NextResponse, value: string): void {
  response.cookies.set(OAUTH_COOKIE, value, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/api/auth",
    maxAge: 600
  });
}

export function clearBindingCookie(response: NextResponse): void {
  response.cookies.set(OAUTH_COOKIE, "", { httpOnly: true, path: "/api/auth", maxAge: 0 });
}

/** Only same-site relative paths; rejects //host, /\host, scheme tricks and control characters. */
export function sanitizeReturnTo(value: string | null | undefined): string {
  if (!value) return "/";
  if (!/^\/(?![/\\])[^\u0000-\u001f\\]*$/.test(value)) return "/";
  return value.length > 512 ? "/" : value;
}

/** Fixed vocabulary of error codes surfaced to the UI; upstream error text is never reflected. */
const SAFE_ERRORS = new Set([
  "access_denied",
  "invalid_state",
  "missing_state",
  "missing_code",
  "oauth_exchange_failed",
  "oauth_not_configured",
  "consent_required",
  "interaction_required",
  "login_required"
]);

export function safeOAuthError(code: string | null | undefined): string {
  return code && SAFE_ERRORS.has(code) ? code : "oauth_failed";
}

/** Validates the callback: state exists, matches provider, and the browser cookie matches the flow. */
export function validateCallbackState(
  state: OAuthState | null,
  provider: OAuthProvider,
  request: Request
): state is OAuthState {
  if (!state || state.provider !== provider) return false;
  const cookie = readCookie(request, OAUTH_COOKIE);
  return Boolean(cookie && state.bindingHash && sha256Hex(cookie) === state.bindingHash);
}

export function errorRedirect(returnTo: string, provider: string, code: string): NextResponse {
  const response = NextResponse.redirect(buildAuthErrorRedirect(returnTo, provider, safeOAuthError(code)));
  clearBindingCookie(response);
  return response;
}
