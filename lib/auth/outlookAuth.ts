import { fetchWithTimeout } from "@/lib/security/http";
import { getOutlookOAuthConfig, OUTLOOK_AUTH_SCOPE } from "@/lib/auth/providerConfig";
import { getOAuthTokens, setOAuthTokens, type OAuthTokenSet } from "@/lib/auth/providerStore";

const OUTLOOK_TOKEN_ENDPOINT = "https://login.microsoftonline.com/common/oauth2/v2.0/token";

function parseExpiry(expiresInSeconds: number | undefined): number {
  const expiresInMs = Math.max(60, Number(expiresInSeconds ?? 3600)) * 1000;
  return Date.now() + expiresInMs - 30_000;
}

async function requestOutlookToken(params: URLSearchParams): Promise<OAuthTokenSet> {
  const response = await fetchWithTimeout(OUTLOOK_TOKEN_ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: params.toString()
  });

  if (!response.ok) {
    throw new Error(`Outlook token request failed with status ${response.status}`);
  }

  const payload = (await response.json()) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    scope?: string;
    token_type?: string;
  };

  if (!payload.access_token) {
    throw new Error("Outlook token response did not include access_token");
  }

  return {
    accessToken: payload.access_token,
    refreshToken: payload.refresh_token,
    expiresAt: parseExpiry(payload.expires_in),
    scope: payload.scope,
    tokenType: payload.token_type
  };
}

async function fetchOutlookAccountLabel(accessToken: string): Promise<string | undefined> {
  const response = await fetchWithTimeout("https://graph.microsoft.com/v1.0/me?$select=displayName,userPrincipalName", {
    headers: {
      Authorization: `Bearer ${accessToken}`
    }
  });

  if (!response.ok) {
    return undefined;
  }

  const payload = (await response.json()) as {
    displayName?: string;
    userPrincipalName?: string;
  };

  return payload.userPrincipalName ?? payload.displayName;
}

export async function exchangeOutlookCode(code: string, codeVerifier?: string): Promise<OAuthTokenSet> {
  const config = getOutlookOAuthConfig();
  const params = new URLSearchParams({
    code,
    client_id: config.clientId,
    client_secret: config.clientSecret,
    redirect_uri: config.redirectUri,
    grant_type: "authorization_code",
    ...(codeVerifier ? { code_verifier: codeVerifier } : {}),
    scope: OUTLOOK_AUTH_SCOPE
  });

  const tokens = await requestOutlookToken(params);
  const accountLabel = await fetchOutlookAccountLabel(tokens.accessToken);

  const merged: OAuthTokenSet = {
    ...tokens,
    accountLabel
  };

  setOAuthTokens("outlook", merged);
  return merged;
}

async function refreshOutlookAccessToken(refreshToken: string): Promise<OAuthTokenSet> {
  const config = getOutlookOAuthConfig();
  const params = new URLSearchParams({
    refresh_token: refreshToken,
    client_id: config.clientId,
    client_secret: config.clientSecret,
    grant_type: "refresh_token",
    scope: OUTLOOK_AUTH_SCOPE
  });

  const refreshed = await requestOutlookToken(params);
  return {
    ...refreshed,
    refreshToken: refreshed.refreshToken ?? refreshToken
  };
}

let inflight: Promise<string> | null = null;

export async function getValidOutlookAccessToken(): Promise<string> {
  const tokens = getOAuthTokens("outlook");
  if (!tokens) {
    throw new Error("Outlook Calendar is not connected");
  }

  if (tokens.expiresAt > Date.now() + 10_000) {
    return tokens.accessToken;
  }

  if (!tokens.refreshToken) {
    throw new Error("Outlook token expired and no refresh token is available");
  }

  const refreshToken = tokens.refreshToken;
  // De-duplicate concurrent refreshes (refresh tokens may rotate; parallel use can invalidate the grant).
  inflight ??= (async () => {
    try {
      const refreshed = await refreshOutlookAccessToken(refreshToken);
      const latest = getOAuthTokens("outlook") ?? tokens;
      setOAuthTokens("outlook", { ...latest, ...refreshed, refreshToken: refreshed.refreshToken ?? refreshToken, accountLabel: latest.accountLabel });
      return refreshed.accessToken;
    } finally {
      inflight = null;
    }
  })();
  return inflight;
}
