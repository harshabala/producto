import { NextResponse } from "next/server";
import { exchangeGoogleCode } from "@/lib/auth/googleAuth";
import { consumeOAuthState } from "@/lib/auth/providerStore";
import { buildAuthErrorRedirect, buildAuthSuccessRedirect } from "@/lib/auth/redirect";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);

  const state = searchParams.get("state");
  const code = searchParams.get("code");
  const oauthError = searchParams.get("error");

  if (!state) {
    return NextResponse.redirect(buildAuthErrorRedirect("/", "google", "missing_state"));
  }

  const oauthState = consumeOAuthState(state);
  if (!oauthState || oauthState.provider !== "google") {
    return NextResponse.redirect(buildAuthErrorRedirect("/", "google", "invalid_state"));
  }

  if (oauthError) {
    return NextResponse.redirect(buildAuthErrorRedirect(oauthState.returnTo, "google", oauthError));
  }

  if (!code) {
    return NextResponse.redirect(buildAuthErrorRedirect(oauthState.returnTo, "google", "missing_code"));
  }

  try {
    await exchangeGoogleCode(code);
    return NextResponse.redirect(buildAuthSuccessRedirect(oauthState.returnTo, "google"));
  } catch (error) {
    const message = error instanceof Error ? error.message : "oauth_exchange_failed";
    return NextResponse.redirect(buildAuthErrorRedirect(oauthState.returnTo, "google", message));
  }
}
