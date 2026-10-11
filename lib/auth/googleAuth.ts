import { getGoogleOAuthConfig } from "@/lib/auth/providerConfig";
import { getOAuthTokens, setOAuthTokens, type OAuthTokenSet } from "@/lib/auth/providerStore";

const GOOGLE_TOKEN_ENDPOINT = "https://oauth2.googleapis.com/token";

function parseExpiry(expiresInSeconds: number | undefined): number {
  const expiresInMs = Math.max(60, Number(expiresInSeconds ?? 3600)) * 1000;
  return Date.now() + expiresInMs - 30_000;
}

async function requestGoogleToken(params: URLSearchParams): Promise<OAuthTokenSet> {
  const response = await fetch(GOOGLE_TOKEN_ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: params.toString()
  });

  if (!response.ok) {
    throw new Error(`Google token request failed with status ${response.status}`);
  }

  const payload = (await response.json()) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    scope?: string;
    token_type?: string;
  };

  if (!payload.access_token) {
    throw new Error("Google token response did not include access_token");
  }

  return {
    accessToken: payload.access_token,
    refreshToken: payload.refresh_token,
    expiresAt: parseExpiry(payload.expires_in),
    scope: payload.scope,
    tokenType: payload.token_type
  };
}

async function fetchGoogleAccountLabel(accessToken: string): Promise<string | undefined> {
  const response = await fetch("https://www.googleapis.com/oauth2/v3/userinfo", {
    headers: {
      Authorization: `Bearer ${accessToken}`
    }
  });

  if (!response.ok) {
    return undefined;
  }

  const payload = (await response.json()) as {
    email?: string;
    name?: string;
  };

  return payload.email ?? payload.name;
}

export async function exchangeGoogleCode(code: string): Promise<OAuthTokenSet> {
  const config = getGoogleOAuthConfig();
  const params = new URLSearchParams({
    code,
    client_id: config.clientId,
    client_secret: config.clientSecret,
    redirect_uri: config.redirectUri,
    grant_type: "authorization_code"
  });

  const tokens = await requestGoogleToken(params);
  const accountLabel = await fetchGoogleAccountLabel(tokens.accessToken);

  const merged: OAuthTokenSet = {
    ...tokens,
    accountLabel
  };

  setOAuthTokens("google", merged);
  return merged;
}

async function refreshGoogleAccessToken(refreshToken: string): Promise<OAuthTokenSet> {
  const config = getGoogleOAuthConfig();
  const params = new URLSearchParams({
    refresh_token: refreshToken,
    client_id: config.clientId,
    client_secret: config.clientSecret,
    grant_type: "refresh_token"
  });

  const refreshed = await requestGoogleToken(params);
  return {
    ...refreshed,
    refreshToken
  };
}

export async function getValidGoogleAccessToken(): Promise<string> {
  const tokens = getOAuthTokens("google");
  if (!tokens) {
    throw new Error("Google Calendar is not connected");
  }

  if (tokens.expiresAt > Date.now() + 10_000) {
    return tokens.accessToken;
  }

  if (!tokens.refreshToken) {
    throw new Error("Google token expired and no refresh token is available");
  }

  const refreshed = await refreshGoogleAccessToken(tokens.refreshToken);
  setOAuthTokens("google", {
    ...tokens,
    ...refreshed,
    accountLabel: tokens.accountLabel
  });

  return refreshed.accessToken;
}
