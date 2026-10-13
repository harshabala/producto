export type OAuthProviderConfig = {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
};

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

export function getAppBaseUrl(): string {
  return process.env.APP_BASE_URL ?? "http://localhost:3000";
}

export function getGoogleOAuthConfig(): OAuthProviderConfig {
  const appBaseUrl = getAppBaseUrl();
  return {
    clientId: requireEnv("GOOGLE_CLIENT_ID"),
    clientSecret: requireEnv("GOOGLE_CLIENT_SECRET"),
    redirectUri: process.env.GOOGLE_REDIRECT_URI ?? `${appBaseUrl}/api/auth/google/callback`
  };
}

export function getOutlookOAuthConfig(): OAuthProviderConfig {
  const appBaseUrl = getAppBaseUrl();
  return {
    clientId: requireEnv("OUTLOOK_CLIENT_ID"),
    clientSecret: requireEnv("OUTLOOK_CLIENT_SECRET"),
    redirectUri: process.env.OUTLOOK_REDIRECT_URI ?? `${appBaseUrl}/api/auth/outlook/callback`
  };
}

/** Least privilege: event read/write plus read-only calendar list. No profile, no full calendar scope. */
export const GOOGLE_AUTH_SCOPE = [
  "openid",
  "email",
  "https://www.googleapis.com/auth/calendar.events",
  "https://www.googleapis.com/auth/calendar.calendarlist.readonly"
].join(" ");

export const OUTLOOK_AUTH_SCOPE = ["offline_access", "User.Read", "Calendars.ReadWrite"].join(" ");
