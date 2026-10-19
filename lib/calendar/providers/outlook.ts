import { fetchWithTimeout } from "@/lib/security/http";
import { getValidOutlookAccessToken } from "@/lib/auth/outlookAuth";
import { createEach } from "@/lib/calendar/errors";
import { localDate, localWallClock, weekdayOfDate } from "@/lib/time/zone";
import type { CalendarEvent, EventDraft, ProviderCalendar } from "@/lib/types";

type GraphDateTime = {
  dateTime: string;
  timeZone: string;
};

type GraphEventPayload = {
  id?: string;
  subject?: string;
  bodyPreview?: string;
  body?: {
    content?: string;
  };
  location?: {
    displayName?: string;
  };
  start?: GraphDateTime;
  end?: GraphDateTime;
  isAllDay?: boolean;
};

type GraphCalendarPayload = {
  id?: string;
  name?: string;
  canEdit?: boolean;
  isDefaultCalendar?: boolean;
};

const GRAPH_ORIGIN = "https://graph.microsoft.com";
/** Upper bound on pages fetched per listing. */
const MAX_PAGES = 10;

function normalizeGraphDateTime(value: string): string {
  if (/[zZ]$/.test(value) || /[+-]\d\d:\d\d$/.test(value)) {
    return new Date(value).toISOString();
  }
  return new Date(`${value}Z`).toISOString();
}

function toDateOnly(isoDateTime: string): string {
  return isoDateTime.slice(0, 10);
}

/** Graph dateTimeTimeZone for a draft time: local wall clock in the user's zone, midnight for all-day drafts. */
function toGraphTime(draft: EventDraft, isoDateTime: string, timeZone: string): GraphDateTime {
  if (draft.allDay) {
    return { dateTime: `${toDateOnly(isoDateTime)}T00:00:00`, timeZone };
  }
  return { dateTime: localWallClock(new Date(isoDateTime), timeZone), timeZone };
}

function recurrenceFromDraft(draft: EventDraft, timeZone: string): Record<string, unknown> | undefined {
  const recurrence = draft.recurrence;
  if (!recurrence) {
    return undefined;
  }

  const interval = Math.max(1, recurrence.interval ?? 1);
  // Pattern and range are evaluated in recurrenceTimeZone, so weekdays and dates are the user's local ones.
  const zone = draft.allDay ? "UTC" : timeZone;
  const startDate = localDate(new Date(draft.startISO), zone);

  const pattern: Record<string, unknown> =
    recurrence.frequency === "weekly"
      ? {
          type: "weekly",
          interval,
          daysOfWeek: recurrence.byWeekday?.length ? recurrence.byWeekday : [weekdayOfDate(startDate)],
          firstDayOfWeek: "monday"
        }
      : {
          type: "daily",
          interval
        };

  const range: Record<string, unknown> = {
    type: "noEnd",
    startDate,
    recurrenceTimeZone: timeZone
  };

  if (recurrence.count && recurrence.count > 0) {
    range.type = "numbered";
    range.numberOfOccurrences = recurrence.count;
  } else if (recurrence.untilISO) {
    range.type = "endDate";
    range.endDate = localDate(new Date(recurrence.untilISO), timeZone);
  }

  return {
    pattern,
    range
  };
}

function mapOutlookEvent(item: GraphEventPayload): CalendarEvent {
  return {
    id: item.id ?? crypto.randomUUID(),
    provider: "outlook",
    title: item.subject ?? "Untitled",
    description: item.bodyPreview ?? item.body?.content,
    location: item.location?.displayName,
    startISO: normalizeGraphDateTime(item.start?.dateTime ?? new Date().toISOString()),
    endISO: normalizeGraphDateTime(item.end?.dateTime ?? new Date().toISOString()),
    allDay: Boolean(item.isAllDay)
  };
}

function outlookCalendarViewEndpoint(calendarId?: string): string {
  if (!calendarId) {
    return `${GRAPH_ORIGIN}/v1.0/me/calendarView`;
  }
  return `${GRAPH_ORIGIN}/v1.0/me/calendars/${encodeURIComponent(calendarId)}/calendarView`;
}

function outlookCreateEventEndpoint(calendarId?: string): string {
  if (!calendarId) {
    return `${GRAPH_ORIGIN}/v1.0/me/events`;
  }
  return `${GRAPH_ORIGIN}/v1.0/me/calendars/${encodeURIComponent(calendarId)}/events`;
}

export async function listOutlookCalendars(): Promise<ProviderCalendar[]> {
  const accessToken = await getValidOutlookAccessToken();

  const url = new URL(`${GRAPH_ORIGIN}/v1.0/me/calendars`);
  url.searchParams.set("$select", "id,name,canEdit,isDefaultCalendar");
  url.searchParams.set("$top", "500");

  const response = await fetchWithTimeout(url.toString(), {
    headers: {
      Authorization: `Bearer ${accessToken}`
    }
  });

  if (!response.ok) {
    throw new Error(`Outlook list calendars failed with status ${response.status}`);
  }

  const payload = (await response.json()) as {
    value?: GraphCalendarPayload[];
  };

  const calendars = (payload.value ?? [])
    .filter((item) => Boolean(item.id))
    .map((item) => ({
      id: item.id!,
      name: item.name ?? item.id!,
      primary: Boolean(item.isDefaultCalendar),
      canWrite: item.canEdit !== false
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

export async function listOutlookEvents(
  input: { timeMinISO: string; timeMaxISO: string },
  calendarId?: string
): Promise<CalendarEvent[]> {
  const accessToken = await getValidOutlookAccessToken();

  const first = new URL(outlookCalendarViewEndpoint(calendarId));
  first.searchParams.set("startDateTime", input.timeMinISO);
  first.searchParams.set("endDateTime", input.timeMaxISO);
  first.searchParams.set("$top", "1000");
  first.searchParams.set("$orderby", "start/dateTime");

  const events: CalendarEvent[] = [];
  let next: string | undefined = first.toString();

  for (let page = 0; page < MAX_PAGES && next; page += 1) {
    const response = await fetchWithTimeout(next, {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Prefer: 'outlook.timezone="UTC"'
      }
    });

    if (!response.ok) {
      throw new Error(`Outlook list events failed with status ${response.status}`);
    }

    const payload = (await response.json()) as {
      value?: GraphEventPayload[];
      "@odata.nextLink"?: string;
    };

    events.push(...(payload.value ?? []).map(mapOutlookEvent));
    next = payload["@odata.nextLink"];
    // The bearer token must only ever go to Graph itself.
    if (next && !isGraphUrl(next)) next = undefined;
  }

  return events;
}

function isGraphUrl(value: string): boolean {
  try {
    return new URL(value).origin === GRAPH_ORIGIN;
  } catch {
    return false;
  }
}

export async function createOutlookEvents(drafts: EventDraft[], calendarId?: string, timeZone = "UTC"): Promise<CalendarEvent[]> {
  if (!drafts.length) {
    return [];
  }

  const accessToken = await getValidOutlookAccessToken();

  return createEach("outlook", drafts, async (draft) => {
    const body: Record<string, unknown> = {
      subject: draft.title,
      body: {
        contentType: "Text",
        content: draft.description ?? ""
      },
      start: toGraphTime(draft, draft.startISO, timeZone),
      end: toGraphTime(draft, draft.endISO, timeZone),
      location: {
        displayName: draft.location ?? ""
      },
      isAllDay: Boolean(draft.allDay)
    };

    const recurrence = recurrenceFromDraft(draft, timeZone);
    if (recurrence) {
      body.recurrence = recurrence;
    }

    const response = await fetchWithTimeout(outlookCreateEventEndpoint(calendarId), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${accessToken}`,
        Prefer: 'outlook.timezone="UTC"'
      },
      body: JSON.stringify(body)
    });

    if (!response.ok) {
      throw new Error(`Outlook create event failed with status ${response.status}`);
    }

    return mapOutlookEvent((await response.json()) as GraphEventPayload);
  });
}
