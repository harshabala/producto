import { getAppBaseUrl } from "@/lib/auth/providerConfig";

function withQuery(path: string, params: Record<string, string>): string {
  const base = getAppBaseUrl();
  const url = new URL(path, base);

  for (const [key, value] of Object.entries(params)) {
    url.searchParams.set(key, value);
  }

  return url.toString();
}

export function buildAuthSuccessRedirect(returnTo: string, provider: string): string {
  return withQuery(returnTo, {
    oauth: provider,
    status: "connected"
  });
}

export function buildAuthErrorRedirect(returnTo: string, provider: string, message: string): string {
  return withQuery(returnTo, {
    oauth: provider,
    status: "error",
    message
  });
}
