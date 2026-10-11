import { NextResponse } from "next/server";
import { buildAuthErrorRedirect } from "@/lib/auth/redirect";
import { GOOGLE_AUTH_SCOPE, getGoogleOAuthConfig } from "@/lib/auth/providerConfig";
import { putOAuthState } from "@/lib/auth/providerStore";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const requestedReturnTo = searchParams.get("returnTo") ?? "/";
  const returnTo = requestedReturnTo.startsWith("/") ? requestedReturnTo : "/";

  try {
    const config = getGoogleOAuthConfig();
    const state = crypto.randomUUID();

    putOAuthState(state, {
      provider: "google",
      returnTo,
      createdAt: Date.now()
    });

    const authUrl = new URL("https://accounts.google.com/o/oauth2/v2/auth");
    authUrl.searchParams.set("client_id", config.clientId);
    authUrl.searchParams.set("redirect_uri", config.redirectUri);
    authUrl.searchParams.set("response_type", "code");
    authUrl.searchParams.set("scope", GOOGLE_AUTH_SCOPE);
    authUrl.searchParams.set("access_type", "offline");
    authUrl.searchParams.set("prompt", "consent");
    authUrl.searchParams.set("include_granted_scopes", "true");
    authUrl.searchParams.set("state", state);

    return NextResponse.redirect(authUrl.toString());
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to start Google OAuth";
    return NextResponse.redirect(buildAuthErrorRedirect(returnTo, "google", message));
  }
}
