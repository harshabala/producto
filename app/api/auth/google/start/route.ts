import { NextResponse } from "next/server";
import { newBinding, newPkce, sanitizeReturnTo, setBindingCookie, errorRedirect } from "@/lib/auth/oauthFlow";
import { GOOGLE_AUTH_SCOPE, getGoogleOAuthConfig } from "@/lib/auth/providerConfig";
import { putOAuthState } from "@/lib/auth/providerStore";
import { log, errorInfo } from "@/lib/log";
import { clientKey, rateLimit } from "@/lib/security/rateLimit";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const returnTo = sanitizeReturnTo(searchParams.get("returnTo"));

  if (!rateLimit(`oauth-start:${clientKey(request)}`, 20, 60_000).ok) {
    return new NextResponse("Too many requests", { status: 429 });
  }

  try {
    const config = getGoogleOAuthConfig();
    const state = crypto.randomUUID();
    const pkce = newPkce();
    const binding = newBinding();

    putOAuthState(state, {
      provider: "google",
      returnTo,
      createdAt: Date.now(),
      codeVerifier: pkce.verifier,
      bindingHash: binding.hash
    });

    const authUrl = new URL("https://accounts.google.com/o/oauth2/v2/auth");
    authUrl.searchParams.set("client_id", config.clientId);
    authUrl.searchParams.set("redirect_uri", config.redirectUri);
    authUrl.searchParams.set("response_type", "code");
    authUrl.searchParams.set("scope", GOOGLE_AUTH_SCOPE);
    authUrl.searchParams.set("access_type", "offline");
    authUrl.searchParams.set("prompt", "consent");
    authUrl.searchParams.set("code_challenge", pkce.challenge);
    authUrl.searchParams.set("code_challenge_method", "S256");
    authUrl.searchParams.set("state", state);

    const response = NextResponse.redirect(authUrl.toString());
    setBindingCookie(response, binding.value);
    return response;
  } catch (error) {
    log.warn("oauth start failed", { provider: "google", ...errorInfo(error) });
    return errorRedirect(returnTo, "google", "oauth_not_configured");
  }
}
