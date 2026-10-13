import { fetchWithTimeout } from "@/lib/security/http";
import { getValidOutlookAccessToken } from "@/lib/auth/outlookAuth";
import type { CalendarEvent, EventDraft, ProviderCalendar, Weekday } from "@/lib/types";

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

const INDEX_TO_WEEKDAY: Record<number, Weekday> = {
  0: "sunday",
  1: "monday",
  2: "tuesday",
  3: "wednesday",
  4: "thursday",
  5: "friday",
  6: "saturday"
};

function normalizeGraphDateTime(value: string): string {
  if (/[zZ]$/.test(value) || /[+-]\d\d:\d\d$/.test(value)) {
    return new Date(value).toISOString();
  }
  return new Date(`${value}Z`).toISOString();
}

function toGraphDateTime(isoDateTime: string): string {
  return new Date(isoDateTime).toISOString().replace("Z", "");
}

function toDateOnly(isoDateTime: string): string {
  return isoDateTime.slice(0, 10);
}

function weekdayFromStartISO(startISO: string): Weekday {
  const date = new Date(startISO);
  const weekday = INDEX_TO_WEEKDAY[date.getUTCDay()];
  return weekday ?? "monday";
}

function recurrenceFromDraft(draft: EventDraft): Record<string, unknown> | undefined {
  const recurrence = draft.recurrence;
  if (!recurrence) {
    return undefined;
  }

  const interval = Math.max(1, recurrence.interval ?? 1);
  const startDate = toDateOnly(draft.startISO);

  const pattern: Record<string, unknown> =
    recurrence.frequency === "weekly"
      ? {
          type: "weekly",
          interval,
          daysOfWeek:
            recurrence.byWeekday?.length
              ? recurrence.byWeekday
              : [weekdayFromStartISO(draft.startISO)],
          firstDayOfWeek: "monday"
        }
      : {
          type: "daily",
          interval
        };

  const range: Record<string, unknown> = {
    type: "noEnd",
    startDate,
    recurrenceTimeZone: "UTC"
  };

  if (recurrence.count && recurrence.count > 0) {
    range.type = "numbered";
    range.numberOfOccurrences = recurrence.count;
  } else if (recurrence.untilISO) {
    range.type = "endDate";
    range.endDate = toDateOnly(recurrence.untilISO);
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
    return "https://graph.microsoft.com/v1.0/me/calendarView";
  }
  return `https://graph.microsoft.com/v1.0/me/calendars/${encodeURIComponent(calendarId)}/calendarView`;
}

function outlookCreateEventEndpoint(calendarId?: string): string {
  if (!calendarId) {
    return "https://graph.microsoft.com/v1.0/me/events";
  }
  return `https://graph.microsoft.com/v1.0/me/calendars/${encodeURIComponent(calendarId)}/events`;
}

export async function listOutlookCalendars(): Promise<ProviderCalendar[]> {
  const accessToken = await getValidOutlookAccessToken();

  const url = new URL("https://graph.microsoft.com/v1.0/me/calendars");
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

  const url = new URL(outlookCalendarViewEndpoint(calendarId));
  url.searchParams.set("startDateTime", input.timeMinISO);
  url.searchParams.set("endDateTime", input.timeMaxISO);
  url.searchParams.set("$top", "1000");
  url.searchParams.set("$orderby", "start/dateTime");

  const response = await fetchWithTimeout(url.toString(), {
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
  };

  return (payload.value ?? []).map(mapOutlookEvent);
}

export async function createOutlookEvents(drafts: EventDraft[], calendarId?: string): Promise<CalendarEvent[]> {
  if (!drafts.length) {
    return [];
  }

  const accessToken = await getValidOutlookAccessToken();
  const created: CalendarEvent[] = [];

  for (const draft of drafts) {
    const body: Record<string, unknown> = {
      subject: draft.title,
      body: {
        contentType: "Text",
        content: draft.description ?? ""
      },
      start: {
        dateTime: toGraphDateTime(draft.startISO),
        timeZone: "UTC"
      },
      end: {
        dateTime: toGraphDateTime(draft.endISO),
        timeZone: "UTC"
      },
      location: {
        displayName: draft.location ?? ""
      },
      isAllDay: Boolean(draft.allDay)
    };

    const recurrence = recurrenceFromDraft(draft);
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

    const payload = (await response.json()) as GraphEventPayload;
    created.push(mapOutlookEvent(payload));
  }

  return created;
}
