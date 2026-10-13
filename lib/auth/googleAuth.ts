import { fetchWithTimeout } from "@/lib/security/http";
import { getGoogleOAuthConfig } from "@/lib/auth/providerConfig";
import { getOAuthTokens, setOAuthTokens, type OAuthTokenSet } from "@/lib/auth/providerStore";

const GOOGLE_TOKEN_ENDPOINT = "https://oauth2.googleapis.com/token";

function parseExpiry(expiresInSeconds: number | undefined): number {
  const expiresInMs = Math.max(60, Number(expiresInSeconds ?? 3600)) * 1000;
  return Date.now() + expiresInMs - 30_000;
}

async function requestGoogleToken(params: URLSearchParams): Promise<OAuthTokenSet> {
  const response = await fetchWithTimeout(GOOGLE_TOKEN_ENDPOINT, {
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
  const response = await fetchWithTimeout("https://www.googleapis.com/oauth2/v3/userinfo", {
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

export async function exchangeGoogleCode(code: string, codeVerifier?: string): Promise<OAuthTokenSet> {
  const config = getGoogleOAuthConfig();
  const params = new URLSearchParams({
    code,
    client_id: config.clientId,
    client_secret: config.clientSecret,
    redirect_uri: config.redirectUri,
    grant_type: "authorization_code",
    ...(codeVerifier ? { code_verifier: codeVerifier } : {})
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
    refreshToken: refreshed.refreshToken ?? refreshToken
  };
}

let inflight: Promise<string> | null = null;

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

  const refreshToken = tokens.refreshToken;
  // De-duplicate concurrent refreshes (refresh tokens may rotate; parallel use can invalidate the grant).
  inflight ??= (async () => {
    try {
      const refreshed = await refreshGoogleAccessToken(refreshToken);
      const latest = getOAuthTokens("google") ?? tokens;
      setOAuthTokens("google", { ...latest, ...refreshed, refreshToken: refreshed.refreshToken ?? refreshToken, accountLabel: latest.accountLabel });
      return refreshed.accessToken;
    } finally {
      inflight = null;
    }
  })();
  return inflight;
}

/** Best-effort upstream revocation of the refresh (or access) token. Never throws. */
export async function revokeGoogleToken(): Promise<boolean> {
  const tokens = getOAuthTokens("google");
  const token = tokens?.refreshToken ?? tokens?.accessToken;
  if (!token) return false;
  try {
    const response = await fetchWithTimeout("https://oauth2.googleapis.com/revoke", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ token }).toString()
    });
    return response.ok;
  } catch {
    return false;
  }
}
