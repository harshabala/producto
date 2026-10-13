import { fetchWithTimeout } from "@/lib/security/http";
import { getValidGoogleAccessToken } from "@/lib/auth/googleAuth";
import type { CalendarEvent, EventDraft, ProviderCalendar, RecurrenceRule, Weekday } from "@/lib/types";

const GOOGLE_API_ROOT = "https://www.googleapis.com/calendar/v3";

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

const WEEKDAY_TO_RRULE_DAY: Record<Weekday, string> = {
  monday: "MO",
  tuesday: "TU",
  wednesday: "WE",
  thursday: "TH",
  friday: "FR",
  saturday: "SA",
  sunday: "SU"
};

const INDEX_TO_WEEKDAY: Record<number, Weekday> = {
  0: "sunday",
  1: "monday",
  2: "tuesday",
  3: "wednesday",
  4: "thursday",
  5: "friday",
  6: "saturday"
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

function formatRRuleDate(date: Date): string {
  const y = date.getUTCFullYear().toString().padStart(4, "0");
  const m = (date.getUTCMonth() + 1).toString().padStart(2, "0");
  const d = date.getUTCDate().toString().padStart(2, "0");
  const hh = date.getUTCHours().toString().padStart(2, "0");
  const mm = date.getUTCMinutes().toString().padStart(2, "0");
  const ss = date.getUTCSeconds().toString().padStart(2, "0");
  return `${y}${m}${d}T${hh}${mm}${ss}Z`;
}

function weekdayFromStartISO(startISO: string): Weekday {
  const date = new Date(startISO);
  const weekday = INDEX_TO_WEEKDAY[date.getUTCDay()];
  return weekday ?? "monday";
}

function buildGoogleRRule(recurrence: RecurrenceRule, startISO: string): string {
  const parts: string[] = [`FREQ=${recurrence.frequency.toUpperCase()}`];

  if (recurrence.interval && recurrence.interval > 1) {
    parts.push(`INTERVAL=${recurrence.interval}`);
  }

  if (recurrence.frequency === "weekly") {
    const weekdays = recurrence.byWeekday?.length ? recurrence.byWeekday : [weekdayFromStartISO(startISO)];
    const byDay = weekdays.map((weekday) => WEEKDAY_TO_RRULE_DAY[weekday]).join(",");
    parts.push(`BYDAY=${byDay}`);
  }

  if (recurrence.count && recurrence.count > 0) {
    parts.push(`COUNT=${recurrence.count}`);
  } else if (recurrence.untilISO) {
    parts.push(`UNTIL=${formatRRuleDate(new Date(recurrence.untilISO))}`);
  }

  return `RRULE:${parts.join(";")}`;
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

  const url = new URL(googleEventsEndpoint(calendarId));
  url.searchParams.set("singleEvents", "true");
  url.searchParams.set("orderBy", "startTime");
  url.searchParams.set("maxResults", "2500");
  url.searchParams.set("timeMin", input.timeMinISO);
  url.searchParams.set("timeMax", input.timeMaxISO);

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
  };

  return (payload.items ?? []).map(mapGoogleEvent);
}

export async function createGoogleEvents(drafts: EventDraft[], calendarId = "primary"): Promise<CalendarEvent[]> {
  if (!drafts.length) {
    return [];
  }

  const accessToken = await getValidGoogleAccessToken();
  const created: CalendarEvent[] = [];

  for (const draft of drafts) {
    const body: Record<string, unknown> = {
      summary: draft.title,
      description: draft.description,
      location: draft.location
    };

    if (draft.allDay) {
      body.start = { date: toDateOnly(draft.startISO) };
      body.end = { date: toDateOnly(draft.endISO) };
    } else {
      body.start = { dateTime: draft.startISO };
      body.end = { dateTime: draft.endISO };
    }

    if (draft.recurrence) {
      body.recurrence = [buildGoogleRRule(draft.recurrence, draft.startISO)];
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

    const payload = (await response.json()) as GoogleEventPayload;
    created.push(mapGoogleEvent(payload));
  }

  return created;
}
