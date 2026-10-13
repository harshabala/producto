import { NextResponse } from "next/server";
import { exchangeOutlookCode } from "@/lib/auth/outlookAuth";
import { clearBindingCookie, errorRedirect, validateCallbackState } from "@/lib/auth/oauthFlow";
import { consumeOAuthState } from "@/lib/auth/providerStore";
import { buildAuthSuccessRedirect } from "@/lib/auth/redirect";
import { log, errorInfo } from "@/lib/log";
import { clientKey, rateLimit } from "@/lib/security/rateLimit";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);

  if (!rateLimit(`oauth-cb:${clientKey(request)}`, 30, 60_000).ok) {
    return new NextResponse("Too many requests", { status: 429 });
  }

  const state = searchParams.get("state");
  const code = searchParams.get("code");
  const oauthError = searchParams.get("error");

  if (!state) {
    return errorRedirect("/", "outlook", "missing_state");
  }

  // State is single use and bound to the initiating browser via an HttpOnly cookie.
  const oauthState = consumeOAuthState(state);
  if (!validateCallbackState(oauthState, "outlook", request)) {
    return errorRedirect("/", "outlook", "invalid_state");
  }

  if (oauthError) {
    return errorRedirect(oauthState.returnTo, "outlook", oauthError);
  }

  if (!code) {
    return errorRedirect(oauthState.returnTo, "outlook", "missing_code");
  }

  try {
    await exchangeOutlookCode(code, oauthState.codeVerifier);
    const response = NextResponse.redirect(buildAuthSuccessRedirect(oauthState.returnTo, "outlook"));
    clearBindingCookie(response);
    log.info("oauth connected", { provider: "outlook" });
    return response;
  } catch (error) {
    log.warn("oauth exchange failed", { provider: "outlook", ...errorInfo(error) });
    return errorRedirect(oauthState.returnTo, "outlook", "oauth_exchange_failed");
  }
}
