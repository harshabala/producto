import { NextResponse } from "next/server";
import { exchangeOutlookCode } from "@/lib/auth/outlookAuth";
import { consumeOAuthState } from "@/lib/auth/providerStore";
import { buildAuthErrorRedirect, buildAuthSuccessRedirect } from "@/lib/auth/redirect";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);

  const state = searchParams.get("state");
  const code = searchParams.get("code");
  const oauthError = searchParams.get("error");

  if (!state) {
    return NextResponse.redirect(buildAuthErrorRedirect("/", "outlook", "missing_state"));
  }

  const oauthState = consumeOAuthState(state);
  if (!oauthState || oauthState.provider !== "outlook") {
    return NextResponse.redirect(buildAuthErrorRedirect("/", "outlook", "invalid_state"));
  }

  if (oauthError) {
    return NextResponse.redirect(buildAuthErrorRedirect(oauthState.returnTo, "outlook", oauthError));
  }

  if (!code) {
    return NextResponse.redirect(buildAuthErrorRedirect(oauthState.returnTo, "outlook", "missing_code"));
  }

  try {
    await exchangeOutlookCode(code);
    return NextResponse.redirect(buildAuthSuccessRedirect(oauthState.returnTo, "outlook"));
  } catch (error) {
    const message = error instanceof Error ? error.message : "oauth_exchange_failed";
    return NextResponse.redirect(buildAuthErrorRedirect(oauthState.returnTo, "outlook", message));
  }
}
