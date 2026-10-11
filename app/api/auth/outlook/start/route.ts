import { NextResponse } from "next/server";
import { buildAuthErrorRedirect } from "@/lib/auth/redirect";
import { OUTLOOK_AUTH_SCOPE, getOutlookOAuthConfig } from "@/lib/auth/providerConfig";
import { putOAuthState } from "@/lib/auth/providerStore";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const requestedReturnTo = searchParams.get("returnTo") ?? "/";
  const returnTo = requestedReturnTo.startsWith("/") ? requestedReturnTo : "/";

  try {
    const config = getOutlookOAuthConfig();
    const state = crypto.randomUUID();

    putOAuthState(state, {
      provider: "outlook",
      returnTo,
      createdAt: Date.now()
    });

    const authUrl = new URL("https://login.microsoftonline.com/common/oauth2/v2.0/authorize");
    authUrl.searchParams.set("client_id", config.clientId);
    authUrl.searchParams.set("redirect_uri", config.redirectUri);
    authUrl.searchParams.set("response_type", "code");
    authUrl.searchParams.set("response_mode", "query");
    authUrl.searchParams.set("scope", OUTLOOK_AUTH_SCOPE);
    authUrl.searchParams.set("state", state);

    return NextResponse.redirect(authUrl.toString());
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to start Outlook OAuth";
    return NextResponse.redirect(buildAuthErrorRedirect(returnTo, "outlook", message));
  }
}
