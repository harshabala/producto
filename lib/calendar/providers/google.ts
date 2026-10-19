import { createEach } from "@/lib/calendar/errors";
import { fetchWithTimeout } from "@/lib/security/http";
import { getValidGoogleAccessToken } from "@/lib/auth/googleAuth";
import { buildRRule } from "@/lib/calendar/rrule";
import { localWallClock, localWeekday, weekdayOfDate } from "@/lib/time/zone";
import type { CalendarEvent, EventDraft, ProviderCalendar, RecurrenceRule } from "@/lib/types";

const GOOGLE_API_ROOT = "https://www.googleapis.com/calendar/v3";
/** Upper bound on pages fetched per listing (2500 events each). */
const MAX_PAGES = 10;

type GoogleEventPayload = {
  id?: string;
  summary?: string;
  description?: string;
  location?: string;
  start?: {
    dateTime?: string;
    date?: string;
  };
  end?: {
    dateTime?: string;
    date?: string;
  };
};

type GoogleCalendarListItem = {
  id?: string;
  summary?: string;
  primary?: boolean;
  accessRole?: string;
};

function toIsoFromGoogleDate(dateTime?: string, date?: string): string {
  if (dateTime) {
    return new Date(dateTime).toISOString();
  }
  if (date) {
    return new Date(`${date}T00:00:00.000Z`).toISOString();
  }
  return new Date().toISOString();
}

function toDateOnly(isoDateTime: string): string {
  return isoDateTime.slice(0, 10);
}

/** RRULE for a series whose DTSTART is expressed in `timeZone`; byWeekday and dates are local to it. */
function buildGoogleRRule(draft: EventDraft & { recurrence: RecurrenceRule }, timeZone: string): string {
  return `RRULE:${buildRRule(draft.recurrence, {
    weekdayFallback: draft.allDay ? weekdayOfDate(toDateOnly(draft.startISO)) : localWeekday(new Date(draft.startISO), timeZone),
    untilAsDate: draft.allDay,
    timeZone
  })}`;
}

function mapGoogleEvent(item: GoogleEventPayload): CalendarEvent {
  const allDay = Boolean(item.start?.date && item.end?.date);

  return {
    id: item.id ?? crypto.randomUUID(),
    provider: "google",
    title: item.summary ?? "Untitled",
    description: item.description,
    location: item.location,
    startISO: toIsoFromGoogleDate(item.start?.dateTime, item.start?.date),
    endISO: toIsoFromGoogleDate(item.end?.dateTime, item.end?.date),
    allDay
  };
}

function googleEventsEndpoint(calendarId: string): string {
  return `${GOOGLE_API_ROOT}/calendars/${encodeURIComponent(calendarId)}/events`;
}

export async function listGoogleCalendars(): Promise<ProviderCalendar[]> {
  const accessToken = await getValidGoogleAccessToken();

  const url = new URL(`${GOOGLE_API_ROOT}/users/me/calendarList`);
  url.searchParams.set("minAccessRole", "writer");
  url.searchParams.set("showHidden", "false");
  url.searchParams.set("maxResults", "250");

  const response = await fetchWithTimeout(url.toString(), {
    headers: {
      Authorization: `Bearer ${accessToken}`
    }
  });

  if (!response.ok) {
    throw new Error(`Google list calendars failed with status ${response.status}`);
  }

  const payload = (await response.json()) as {
    items?: GoogleCalendarListItem[];
  };

  const calendars = (payload.items ?? [])
    .filter((item) => Boolean(item.id))
    .map((item) => ({
      id: item.id!,
      name: item.summary ?? item.id!,
      primary: Boolean(item.primary),
      canWrite: item.accessRole === "owner" || item.accessRole === "writer"
    }))
    .filter((item) => item.canWrite);

  calendars.sort((a, b) => {
    if (a.primary && !b.primary) {
      return -1;
    }
    if (!a.primary && b.primary) {
      return 1;
    }
    return a.name.localeCompare(b.name);
  });

  return calendars;
}

export async function listGoogleEvents(
  input: { timeMinISO: string; timeMaxISO: string },
  calendarId = "primary"
): Promise<CalendarEvent[]> {
  const accessToken = await getValidGoogleAccessToken();
  const events: CalendarEvent[] = [];
  let pageToken: string | undefined;

  for (let page = 0; page < MAX_PAGES; page += 1) {
    const url = new URL(googleEventsEndpoint(calendarId));
    url.searchParams.set("singleEvents", "true");
    url.searchParams.set("orderBy", "startTime");
    url.searchParams.set("maxResults", "2500");
    url.searchParams.set("timeMin", input.timeMinISO);
    url.searchParams.set("timeMax", input.timeMaxISO);
    if (pageToken) url.searchParams.set("pageToken", pageToken);

    const response = await fetchWithTimeout(url.toString(), {
      headers: {
        Authorization: `Bearer ${accessToken}`
      }
    });

    if (!response.ok) {
      throw new Error(`Google list events failed with status ${response.status}`);
    }

    const payload = (await response.json()) as {
      items?: GoogleEventPayload[];
      nextPageToken?: string;
    };

    events.push(...(payload.items ?? []).map(mapGoogleEvent));
    pageToken = payload.nextPageToken;
    if (!pageToken) break;
  }

  return events;
}

export async function createGoogleEvents(drafts: EventDraft[], calendarId = "primary", timeZone = "UTC"): Promise<CalendarEvent[]> {
  if (!drafts.length) {
    return [];
  }

  const accessToken = await getValidGoogleAccessToken();

  return createEach("google", drafts, async (draft) => {
    const body: Record<string, unknown> = {
      summary: draft.title,
      description: draft.description,
      location: draft.location
    };

    if (draft.allDay) {
      body.start = { date: toDateOnly(draft.startISO) };
      body.end = { date: toDateOnly(draft.endISO) };
    } else {
      // Google requires timeZone for recurring events; it also keeps the series on local time across DST.
      body.start = { dateTime: localWallClock(new Date(draft.startISO), timeZone), timeZone };
      body.end = { dateTime: localWallClock(new Date(draft.endISO), timeZone), timeZone };
    }

    if (draft.recurrence) {
      body.recurrence = [buildGoogleRRule({ ...draft, recurrence: draft.recurrence }, timeZone)];
    }

    const response = await fetchWithTimeout(googleEventsEndpoint(calendarId), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${accessToken}`
      },
      body: JSON.stringify(body)
    });

    if (!response.ok) {
      throw new Error(`Google create event failed with status ${response.status}`);
    }

    return mapGoogleEvent((await response.json()) as GoogleEventPayload);
  });
}
