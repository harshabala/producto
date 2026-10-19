import {
  clearProviderError,
  getProviderConnectionStatus,
  getSelectedCalendar,
  setProviderError,
  setSelectedCalendar
} from "@/lib/auth/providerStore";
import { createGoogleEvents, listGoogleCalendars, listGoogleEvents } from "@/lib/calendar/providers/google";
import { createICloudEvents, listICloudCalendars, listICloudEvents } from "@/lib/calendar/providers/icloud";
import { createOutlookEvents, listOutlookCalendars, listOutlookEvents } from "@/lib/calendar/providers/outlook";
import { ProviderCreateError } from "@/lib/calendar/errors";
import { HttpError, UserError } from "@/lib/security/http";
import { PROVIDER_LABELS } from "@/lib/constants";
import { appendEvents, listEvents } from "@/lib/store/runtimeStore";
import type { CalendarEvent, CalendarProvider, EventDraft, ProviderCalendar } from "@/lib/types";

export const calendarProviderLabels = PROVIDER_LABELS;

function pickTargets(draft: EventDraft, selectedProviders: CalendarProvider[]): CalendarProvider[] {
  const explicitTargets = draft.providerTargets?.length ? draft.providerTargets : selectedProviders;
  const filtered = explicitTargets.filter((provider) => selectedProviders.includes(provider));
  return filtered.length ? filtered : selectedProviders;
}

function isProviderConnected(provider: CalendarProvider): boolean {
  return getProviderConnectionStatus()[provider].connected;
}

function buildDefaultRange(): { timeMinISO: string; timeMaxISO: string } {
  const now = new Date();
  const timeMin = new Date(now);
  const timeMax = new Date(now);
  timeMin.setUTCDate(timeMin.getUTCDate() - 45);
  timeMax.setUTCDate(timeMax.getUTCDate() + 365);

  return {
    timeMinISO: timeMin.toISOString(),
    timeMaxISO: timeMax.toISOString()
  };
}

function dedupeEvents(events: CalendarEvent[]): CalendarEvent[] {
  const seen = new Set<string>();
  const deduped: CalendarEvent[] = [];

  for (const event of events) {
    const key = `${event.provider}:${event.id}:${event.startISO}:${event.endISO}`;
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    deduped.push(event);
  }

  return deduped.sort((a, b) => a.startISO.localeCompare(b.startISO));
}

function defaultCalendarIdForProvider(provider: CalendarProvider): string | undefined {
  if (provider === "google") {
    return "primary";
  }
  return undefined;
}

function selectedCalendarIdForProvider(provider: CalendarProvider): string | undefined {
  return getSelectedCalendar(provider)?.calendarId ?? defaultCalendarIdForProvider(provider);
}

async function listProviderCalendars(provider: CalendarProvider): Promise<ProviderCalendar[]> {
  switch (provider) {
    case "google":
      return listGoogleCalendars();
    case "outlook":
      return listOutlookCalendars();
    case "icloud":
      return listICloudCalendars();
    default:
      return [];
  }
}

function pickDefaultCalendar(calendars: ProviderCalendar[]): ProviderCalendar | null {
  if (!calendars.length) {
    return null;
  }

  return (
    calendars.find((calendar) => calendar.primary) ??
    calendars.find((calendar) => calendar.canWrite !== false) ??
    calendars[0]
  );
}

async function listProviderEvents(
  provider: CalendarProvider,
  range: { timeMinISO: string; timeMaxISO: string },
  selectedCalendarId?: string
): Promise<CalendarEvent[]> {
  switch (provider) {
    case "google":
      return listGoogleEvents(range, selectedCalendarId ?? "primary");
    case "outlook":
      return listOutlookEvents(range, selectedCalendarId);
    case "icloud":
      return listICloudEvents(range, selectedCalendarId);
    default:
      return [];
  }
}

async function createProviderEvents(
  provider: CalendarProvider,
  drafts: EventDraft[],
  selectedCalendarId: string | undefined,
  timeZone: string
): Promise<CalendarEvent[]> {
  switch (provider) {
    case "google":
      return createGoogleEvents(drafts, selectedCalendarId ?? "primary", timeZone);
    case "outlook":
      return createOutlookEvents(drafts, selectedCalendarId, timeZone);
    case "icloud":
      return createICloudEvents(drafts, selectedCalendarId, timeZone);
    default:
      return [];
  }
}

export async function getCalendarsForProvider(provider: CalendarProvider): Promise<{
  calendars: ProviderCalendar[];
  selectedCalendarId?: string;
}> {
  if (!isProviderConnected(provider)) {
    throw new UserError(`${calendarProviderLabels[provider]} is not connected.`);
  }

  const calendars = await listProviderCalendars(provider);
  let selectedCalendarId = selectedCalendarIdForProvider(provider);

  if (!selectedCalendarId) {
    const fallback = pickDefaultCalendar(calendars);
    if (fallback) {
      setSelectedCalendar(provider, {
        calendarId: fallback.id,
        calendarName: fallback.name
      });
      selectedCalendarId = fallback.id;
    }
  }

  if (selectedCalendarId && calendars.length) {
    const selected = calendars.find((calendar) => calendar.id === selectedCalendarId);
    if (!selected) {
      const fallback = pickDefaultCalendar(calendars);
      if (fallback) {
        setSelectedCalendar(provider, {
          calendarId: fallback.id,
          calendarName: fallback.name
        });
        selectedCalendarId = fallback.id;
      }
    }
  }

  return {
    calendars,
    selectedCalendarId
  };
}

export type CreateFailure = { provider: CalendarProvider; created: number };

export type CreateResult = { events: CalendarEvent[]; failures: CreateFailure[] };

/**
 * Writes drafts to each selected provider. A provider that fails does not stop the others, and events
 * already created are always returned with the list of failed providers, so the caller never retries
 * (and duplicates) work that succeeded. Throws only when nothing at all was created.
 */
export async function createEventsFromDrafts(
  drafts: EventDraft[],
  selectedProviders: CalendarProvider[],
  options?: { timezone?: string }
): Promise<CreateResult> {
  const timeZone = options?.timezone ?? "UTC";
  const batches = selectedProviders
    .map((provider) => ({
      provider,
      drafts: drafts
        .filter((draft) => pickTargets(draft, selectedProviders).includes(provider))
        .map((draft) => ({ ...draft, providerTargets: [provider] }))
    }))
    .filter((batch) => batch.drafts.length);

  // Check every target first so a disconnected provider never leaves a half-created plan.
  for (const { provider } of batches) {
    if (!isProviderConnected(provider)) {
      throw new UserError(`${calendarProviderLabels[provider]} is not connected. Connect it before creating events.`);
    }
  }

  const created: CalendarEvent[] = [];
  const failures: CreateFailure[] = [];

  for (const { provider, drafts: providerDrafts } of batches) {
    try {
      const providerEvents = await createProviderEvents(provider, providerDrafts, selectedCalendarIdForProvider(provider), timeZone);
      clearProviderError(provider);
      created.push(...providerEvents);
    } catch (error) {
      const partial = error instanceof ProviderCreateError ? error.created : [];
      created.push(...partial);
      failures.push({ provider, created: partial.length });
      setProviderError(provider, error instanceof Error ? error.message : `Failed to create events in ${provider}`);
    }
  }

  if (failures.length && !created.length) {
    const names = failures.map((failure) => calendarProviderLabels[failure.provider]).join(", ");
    throw new HttpError(502, `Could not create events in ${names}. Nothing was created; check the connection and try again.`);
  }

  appendEvents(created);
  return { events: dedupeEvents(created), failures };
}

export async function getEventsForProviders(
  selectedProviders: CalendarProvider[],
  options?: {
    timeMinISO?: string;
    timeMaxISO?: string;
    strict?: boolean;
  }
): Promise<CalendarEvent[]> {
  const defaults = buildDefaultRange();
  const timeMinISO = options?.timeMinISO ?? defaults.timeMinISO;
  const timeMaxISO = options?.timeMaxISO ?? defaults.timeMaxISO;

  const remote: CalendarEvent[] = [];

  for (const provider of selectedProviders) {
    if (!isProviderConnected(provider)) {
      continue;
    }

    try {
      const providerEvents = await listProviderEvents(
        provider,
        {
          timeMinISO,
          timeMaxISO
        },
        selectedCalendarIdForProvider(provider)
      );
      clearProviderError(provider);
      remote.push(...providerEvents);
    } catch (error) {
      const message = error instanceof Error ? error.message : `Failed to load ${provider} events`;
      setProviderError(provider, message);
      if (options?.strict) {
        throw new UserError(`${calendarProviderLabels[provider]} sync failed. Reconnect the provider and try again.`);
      }
    }
  }

  const cached = listEvents().filter((event) => selectedProviders.includes(event.provider));
  return dedupeEvents([...remote, ...cached]);
}
