import { readEncryptedStore, writeEncryptedStore } from "@/lib/auth/secureStorage";
import { processSingleton } from "@/lib/store/processSingleton";
import type { CalendarProvider, ProviderCalendarSelection, ProviderConnectionStatus } from "@/lib/types";

export type OAuthProvider = Extract<CalendarProvider, "google" | "outlook">;

export type OAuthState = {
  provider: OAuthProvider;
  returnTo: string;
  createdAt: number;
  /** PKCE code verifier (kept server-side only). */
  codeVerifier?: string;
  /** SHA-256 hex of the random cookie value that binds this flow to the initiating browser. */
  bindingHash?: string;
};

export type OAuthTokenSet = {
  accessToken: string;
  refreshToken?: string;
  expiresAt: number;
  tokenType?: string;
  scope?: string;
  accountLabel?: string;
};

export type ICloudCredentials = {
  appleId: string;
  appPassword: string;
  calendarUrl: string;
};

type PersistedAuthData = {
  oauthTokens: Partial<Record<OAuthProvider, OAuthTokenSet>>;
  icloudCredentials: ICloudCredentials | null;
  selectedCalendars: Partial<Record<CalendarProvider, ProviderCalendarSelection>>;
};

const oauthStates = processSingleton("oauthStates", () => new Map<string, OAuthState>());
const lastErrors = processSingleton("providerErrors", () => new Map<CalendarProvider, string>());

const STATE_TTL_MS = 1000 * 60 * 10;
const MAX_PENDING_STATES = 200;
/** Decrypted store cache, shared so a write from one route (e.g. the OAuth callback) is seen by all others. */
const cache = processSingleton("authStoreCache", () => ({ data: null as PersistedAuthData | null }));

function defaultPersistedAuthData(): PersistedAuthData {
  return {
    oauthTokens: {},
    icloudCredentials: null,
    selectedCalendars: {}
  };
}

function readPersistedData(): PersistedAuthData {
  if (cache.data) {
    return cache.data;
  }

  const fallback = defaultPersistedAuthData();
  const loaded = readEncryptedStore<PersistedAuthData>(fallback);

  cache.data = {
    oauthTokens: loaded.oauthTokens ?? {},
    icloudCredentials: loaded.icloudCredentials ?? null,
    selectedCalendars: loaded.selectedCalendars ?? {}
  };

  return cache.data;
}

function writePersistedData(next: PersistedAuthData): void {
  cache.data = next;
  writeEncryptedStore(next);
}

function pruneStates(): void {
  const now = Date.now();
  for (const [stateId, state] of oauthStates.entries()) {
    if (now - state.createdAt > STATE_TTL_MS) {
      oauthStates.delete(stateId);
    }
  }
}

export function putOAuthState(stateId: string, state: OAuthState): void {
  pruneStates();
  if (oauthStates.size >= MAX_PENDING_STATES) {
    const oldest = oauthStates.keys().next().value;
    if (oldest) oauthStates.delete(oldest);
  }
  oauthStates.set(stateId, state);
}

export function consumeOAuthState(stateId: string): OAuthState | null {
  pruneStates();
  const state = oauthStates.get(stateId);
  if (!state) {
    return null;
  }
  oauthStates.delete(stateId);
  return state;
}

export function setOAuthTokens(provider: OAuthProvider, tokens: OAuthTokenSet): void {
  const current = readPersistedData();
  const next: PersistedAuthData = {
    ...current,
    oauthTokens: {
      ...current.oauthTokens,
      [provider]: tokens
    }
  };

  writePersistedData(next);
  lastErrors.delete(provider);
}

export function getOAuthTokens(provider: OAuthProvider): OAuthTokenSet | null {
  const current = readPersistedData();
  return current.oauthTokens[provider] ?? null;
}

export function clearOAuthTokens(provider: OAuthProvider): void {
  const current = readPersistedData();
  const nextTokens = { ...current.oauthTokens };
  delete nextTokens[provider];

  writePersistedData({
    ...current,
    oauthTokens: nextTokens
  });
}

export function setICloudCredentials(credentials: ICloudCredentials): void {
  const current = readPersistedData();
  writePersistedData({
    ...current,
    icloudCredentials: credentials
  });

  lastErrors.delete("icloud");
}

export function getICloudCredentials(): ICloudCredentials | null {
  return readPersistedData().icloudCredentials;
}

export function clearICloudCredentials(): void {
  const current = readPersistedData();
  writePersistedData({
    ...current,
    icloudCredentials: null
  });
}

export function setSelectedCalendar(provider: CalendarProvider, selection: ProviderCalendarSelection): void {
  const current = readPersistedData();

  writePersistedData({
    ...current,
    selectedCalendars: {
      ...current.selectedCalendars,
      [provider]: selection
    }
  });
}

export function getSelectedCalendar(provider: CalendarProvider): ProviderCalendarSelection | null {
  return readPersistedData().selectedCalendars[provider] ?? null;
}

export function clearSelectedCalendar(provider: CalendarProvider): void {
  const current = readPersistedData();
  const nextSelections = { ...current.selectedCalendars };
  delete nextSelections[provider];

  writePersistedData({
    ...current,
    selectedCalendars: nextSelections
  });
}

export function setProviderError(provider: CalendarProvider, errorMessage: string): void {
  lastErrors.set(provider, errorMessage);
}

export function clearProviderError(provider: CalendarProvider): void {
  lastErrors.delete(provider);
}

export function getProviderConnectionStatus(): Record<CalendarProvider, ProviderConnectionStatus> {
  const googleTokens = getOAuthTokens("google");
  const outlookTokens = getOAuthTokens("outlook");
  const icloud = getICloudCredentials();

  return {
    google: {
      connected: Boolean(googleTokens?.accessToken),
      mode: "oauth",
      accountLabel: googleTokens?.accountLabel,
      selectedCalendar: getSelectedCalendar("google") ?? undefined,
      lastError: lastErrors.get("google")
    },
    outlook: {
      connected: Boolean(outlookTokens?.accessToken),
      mode: "oauth",
      accountLabel: outlookTokens?.accountLabel,
      selectedCalendar: getSelectedCalendar("outlook") ?? undefined,
      lastError: lastErrors.get("outlook")
    },
    icloud: {
      connected: Boolean(icloud),
      mode: "caldav",
      accountLabel: icloud?.appleId,
      selectedCalendar: getSelectedCalendar("icloud") ?? undefined,
      lastError: lastErrors.get("icloud")
    }
  };
}
