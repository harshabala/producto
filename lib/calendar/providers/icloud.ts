import { getICloudCredentials, type ICloudCredentials } from "@/lib/auth/providerStore";
import { fetchWithTimeout } from "@/lib/security/http";
import { assertSafeOutboundUrl, icloudUrlPolicy } from "@/lib/security/netGuard";
import type { CalendarEvent, EventDraft, ProviderCalendar, RecurrenceRule, Weekday } from "@/lib/types";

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

/** Every CalDAV request (which carries Basic credentials) passes the SSRF/host allowlist first. */
async function icloudFetch(url: string, init: RequestInit): Promise<Response> {
  await assertSafeOutboundUrl(url, icloudUrlPolicy());
  return fetchWithTimeout(url, init, 20_000);
}

function ensureTrailingSlash(value: string): string {
  return value.endsWith("/") ? value : `${value}/`;
}

function buildBasicAuthHeader(appleId: string, appPassword: string): string {
  const encoded = Buffer.from(`${appleId}:${appPassword}`).toString("base64");
  return `Basic ${encoded}`;
}

function formatCaldavDate(date: Date): string {
  const y = date.getUTCFullYear().toString().padStart(4, "0");
  const m = (date.getUTCMonth() + 1).toString().padStart(2, "0");
  const d = date.getUTCDate().toString().padStart(2, "0");
  const h = date.getUTCHours().toString().padStart(2, "0");
  const min = date.getUTCMinutes().toString().padStart(2, "0");
  const sec = date.getUTCSeconds().toString().padStart(2, "0");
  return `${y}${m}${d}T${h}${min}${sec}Z`;
}

function formatDateOnly(date: Date): string {
  const y = date.getUTCFullYear().toString().padStart(4, "0");
  const m = (date.getUTCMonth() + 1).toString().padStart(2, "0");
  const d = date.getUTCDate().toString().padStart(2, "0");
  return `${y}${m}${d}`;
}

function escapeIcsText(value: string): string {
  return value
    .replace(/\r\n?/g, "\n")
    .replace(/\\/g, "\\\\")
    .replace(/\n/g, "\\n")
    .replace(/,/g, "\\,")
    .replace(/;/g, "\\;");
}

function weekdayFromStartISO(startISO: string): Weekday {
  const date = new Date(startISO);
  const weekday = INDEX_TO_WEEKDAY[date.getUTCDay()];
  return weekday ?? "monday";
}

function buildIcsRRule(recurrence: RecurrenceRule, startISO: string): string {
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
    parts.push(`UNTIL=${formatCaldavDate(new Date(recurrence.untilISO))}`);
  }

  return `RRULE:${parts.join(";")}`;
}

export function buildIcsEvent(eventId: string, draft: EventDraft): string {
  const now = formatCaldavDate(new Date());
  const start = new Date(draft.startISO);
  const end = new Date(draft.endISO);

  const startLine = draft.allDay
    ? `DTSTART;VALUE=DATE:${formatDateOnly(start)}`
    : `DTSTART:${formatCaldavDate(start)}`;

  const endLine = draft.allDay
    ? `DTEND;VALUE=DATE:${formatDateOnly(end)}`
    : `DTEND:${formatCaldavDate(end)}`;

  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Producto//Calendar//EN",
    "CALSCALE:GREGORIAN",
    "BEGIN:VEVENT",
    `UID:${eventId}@producto`,
    `DTSTAMP:${now}`,
    startLine,
    endLine,
    `SUMMARY:${escapeIcsText(draft.title)}`
  ];

  if (draft.recurrence) {
    lines.push(buildIcsRRule(draft.recurrence, draft.startISO));
  }

  if (draft.description) {
    lines.push(`DESCRIPTION:${escapeIcsText(draft.description)}`);
  }

  if (draft.location) {
    lines.push(`LOCATION:${escapeIcsText(draft.location)}`);
  }

  lines.push("END:VEVENT", "END:VCALENDAR", "");
  return lines.join("\r\n");
}

function decodeXml(value: string): string {
  return value
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

function unescapeIcsText(value: string): string {
  return value
    .replace(/\\n/gi, "\n")
    .replace(/\\,/g, ",")
    .replace(/\\;/g, ";")
    .replace(/\\\\/g, "\\");
}

function parseIcsDate(rawValue: string, hasDateOnlyParam: boolean): { iso: string; allDay: boolean } {
  if (hasDateOnlyParam || /^\d{8}$/.test(rawValue)) {
    const y = Number(rawValue.slice(0, 4));
    const m = Number(rawValue.slice(4, 6));
    const d = Number(rawValue.slice(6, 8));
    const date = new Date(Date.UTC(y, m - 1, d, 0, 0, 0));
    return { iso: date.toISOString(), allDay: true };
  }

  const normalized = rawValue.endsWith("Z") ? rawValue : `${rawValue}Z`;
  const y = Number(normalized.slice(0, 4));
  const m = Number(normalized.slice(4, 6));
  const d = Number(normalized.slice(6, 8));
  const hh = Number(normalized.slice(9, 11));
  const mm = Number(normalized.slice(11, 13));
  const ss = Number(normalized.slice(13, 15));
  const date = new Date(Date.UTC(y, m - 1, d, hh, mm, ss));
  return { iso: date.toISOString(), allDay: false };
}

function extractCalendarData(reportXml: string): string[] {
  const matches = reportXml.matchAll(/<[^>]*calendar-data[^>]*>([\s\S]*?)<\/[^>]*calendar-data>/gi);
  const icsBlobs: string[] = [];

  for (const match of matches) {
    if (match[1]) {
      icsBlobs.push(decodeXml(match[1]));
    }
  }

  return icsBlobs;
}

function parseIcsEvents(icsText: string): CalendarEvent[] {
  const unfolded = icsText.replace(/\r?\n[ \t]/g, "");
  const lines = unfolded.split(/\r?\n/);

  const events: CalendarEvent[] = [];

  let inEvent = false;
  let id = crypto.randomUUID();
  let title = "Untitled";
  let description: string | undefined;
  let location: string | undefined;
  let startISO = new Date().toISOString();
  let endISO = new Date().toISOString();
  let allDay = false;

  const reset = () => {
    id = crypto.randomUUID();
    title = "Untitled";
    description = undefined;
    location = undefined;
    startISO = new Date().toISOString();
    endISO = new Date().toISOString();
    allDay = false;
  };

  for (const line of lines) {
    if (line === "BEGIN:VEVENT") {
      inEvent = true;
      reset();
      continue;
    }

    if (line === "END:VEVENT") {
      if (inEvent) {
        events.push({
          id,
          provider: "icloud",
          title,
          description,
          location,
          startISO,
          endISO,
          allDay
        });
      }
      inEvent = false;
      continue;
    }

    if (!inEvent) {
      continue;
    }

    const separator = line.indexOf(":");
    if (separator < 0) {
      continue;
    }

    const keyWithParams = line.slice(0, separator);
    const rawValue = line.slice(separator + 1);
    const [rawKey, ...params] = keyWithParams.split(";");
    const key = rawKey.toUpperCase();

    switch (key) {
      case "UID": {
        id = unescapeIcsText(rawValue).replace(/@.*$/, "") || id;
        break;
      }
      case "SUMMARY": {
        title = unescapeIcsText(rawValue);
        break;
      }
      case "DESCRIPTION": {
        description = unescapeIcsText(rawValue);
        break;
      }
      case "LOCATION": {
        location = unescapeIcsText(rawValue);
        break;
      }
      case "DTSTART": {
        const hasDateOnlyParam = params.some((part) => part.toUpperCase() === "VALUE=DATE");
        const parsed = parseIcsDate(rawValue, hasDateOnlyParam);
        startISO = parsed.iso;
        allDay = parsed.allDay;
        break;
      }
      case "DTEND": {
        const hasDateOnlyParam = params.some((part) => part.toUpperCase() === "VALUE=DATE");
        const parsed = parseIcsDate(rawValue, hasDateOnlyParam);
        endISO = parsed.iso;
        allDay = allDay || parsed.allDay;
        break;
      }
      default:
        break;
    }
  }

  return events;
}

function getRequiredCredentials(): ICloudCredentials {
  const credentials = getICloudCredentials();
  if (!credentials) {
    throw new Error("iCloud Calendar is not connected");
  }
  return credentials;
}

function deriveICloudCollectionRoot(calendarUrl: string): string {
  const normalized = ensureTrailingSlash(calendarUrl);
  const url = new URL(normalized);
  const segments = url.pathname.split("/").filter(Boolean);

  if (segments.length > 0) {
    segments.pop();
  }

  url.pathname = `/${segments.join("/")}/`;
  return url.toString();
}

function calendarNameFromUrl(calendarUrl: string): string {
  const normalized = ensureTrailingSlash(calendarUrl);
  const url = new URL(normalized);
  const segments = url.pathname.split("/").filter(Boolean);
  const raw = segments[segments.length - 1] ?? "Calendar";
  const decoded = decodeURIComponent(raw);
  return decoded.length ? decoded : "Calendar";
}

function parseICloudCalendarCollections(xml: string, baseUrl: string): ProviderCalendar[] {
  const responseBlocks = xml.match(/<[^>]*response[^>]*>[\s\S]*?<\/[^>]*response>/gi) ?? [];

  const calendars: ProviderCalendar[] = [];
  for (const block of responseBlocks) {
    if (!/<[^>]*calendar\s*\/?>/i.test(block)) {
      continue;
    }

    const hrefMatch = block.match(/<[^>]*href[^>]*>([\s\S]*?)<\/[^>]*href>/i);
    if (!hrefMatch?.[1]) {
      continue;
    }

    const hrefValue = decodeXml(hrefMatch[1].trim());
    const calendarUrl = ensureTrailingSlash(new URL(hrefValue, baseUrl).toString());

    const displayMatch = block.match(/<[^>]*displayname[^>]*>([\s\S]*?)<\/[^>]*displayname>/i);
    const name = displayMatch?.[1] ? decodeXml(displayMatch[1].trim()) : calendarNameFromUrl(calendarUrl);

    calendars.push({
      id: calendarUrl,
      name,
      canWrite: true
    });
  }

  const deduped = new Map<string, ProviderCalendar>();
  for (const calendar of calendars) {
    deduped.set(calendar.id, calendar);
  }

  return Array.from(deduped.values());
}

export async function verifyICloudCredentials(credentials: ICloudCredentials): Promise<void> {
  const url = ensureTrailingSlash(credentials.calendarUrl);
  const body = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<d:propfind xmlns:d="DAV:">',
    "  <d:prop>",
    "    <d:displayname />",
    "  </d:prop>",
    "</d:propfind>"
  ].join("\n");

  const response = await icloudFetch(url, {
    method: "PROPFIND",
    headers: {
      Authorization: buildBasicAuthHeader(credentials.appleId, credentials.appPassword),
      "Content-Type": "application/xml; charset=utf-8",
      Depth: "0"
    },
    body
  });

  if (response.status !== 207 && response.status !== 200) {
    throw new Error(`iCloud CalDAV verification failed with status ${response.status}`);
  }
}

export async function listICloudCalendars(): Promise<ProviderCalendar[]> {
  const credentials = getRequiredCredentials();
  const rootUrl = deriveICloudCollectionRoot(credentials.calendarUrl);

  const body = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<d:propfind xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav">',
    "  <d:prop>",
    "    <d:displayname />",
    "    <d:resourcetype />",
    "  </d:prop>",
    "</d:propfind>"
  ].join("\n");

  try {
    const response = await icloudFetch(rootUrl, {
      method: "PROPFIND",
      headers: {
        Authorization: buildBasicAuthHeader(credentials.appleId, credentials.appPassword),
        "Content-Type": "application/xml; charset=utf-8",
        Depth: "1"
      },
      body
    });

    if (response.status !== 207 && response.status !== 200) {
      return [
        {
          id: ensureTrailingSlash(credentials.calendarUrl),
          name: calendarNameFromUrl(credentials.calendarUrl),
          primary: true,
          canWrite: true
        }
      ];
    }

    const xml = await response.text();
    const discovered = parseICloudCalendarCollections(xml, rootUrl);

    if (!discovered.length) {
      return [
        {
          id: ensureTrailingSlash(credentials.calendarUrl),
          name: calendarNameFromUrl(credentials.calendarUrl),
          primary: true,
          canWrite: true
        }
      ];
    }

    const selected = ensureTrailingSlash(credentials.calendarUrl);
    return discovered.map((calendar) => ({
      ...calendar,
      primary: calendar.id === selected
    }));
  } catch {
    return [
      {
        id: ensureTrailingSlash(credentials.calendarUrl),
        name: calendarNameFromUrl(credentials.calendarUrl),
        primary: true,
        canWrite: true
      }
    ];
  }
}

export async function listICloudEvents(
  input: { timeMinISO: string; timeMaxISO: string },
  calendarUrl?: string
): Promise<CalendarEvent[]> {
  const credentials = getRequiredCredentials();
  const url = ensureTrailingSlash(calendarUrl ?? credentials.calendarUrl);

  const start = formatCaldavDate(new Date(input.timeMinISO));
  const end = formatCaldavDate(new Date(input.timeMaxISO));

  const body = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<c:calendar-query xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav">',
    "  <d:prop>",
    "    <d:getetag />",
    "    <c:calendar-data />",
    "  </d:prop>",
    "  <c:filter>",
    '    <c:comp-filter name="VCALENDAR">',
    '      <c:comp-filter name="VEVENT">',
    `        <c:time-range start="${start}" end="${end}"/>`,
    "      </c:comp-filter>",
    "    </c:comp-filter>",
    "  </c:filter>",
    "</c:calendar-query>"
  ].join("\n");

  const response = await icloudFetch(url, {
    method: "REPORT",
    headers: {
      Authorization: buildBasicAuthHeader(credentials.appleId, credentials.appPassword),
      "Content-Type": "application/xml; charset=utf-8",
      Depth: "1"
    },
    body
  });

  if (response.status !== 207 && response.status !== 200) {
    throw new Error(`iCloud list events failed with status ${response.status}`);
  }

  const reportXml = await response.text();
  const blobs = extractCalendarData(reportXml);

  return blobs.flatMap((blob) => parseIcsEvents(blob));
}

export async function createICloudEvents(drafts: EventDraft[], calendarUrl?: string): Promise<CalendarEvent[]> {
  if (!drafts.length) {
    return [];
  }

  const credentials = getRequiredCredentials();
  const baseUrl = ensureTrailingSlash(calendarUrl ?? credentials.calendarUrl);
  const authHeader = buildBasicAuthHeader(credentials.appleId, credentials.appPassword);

  const created: CalendarEvent[] = [];

  for (const draft of drafts) {
    const id = crypto.randomUUID();
    const objectUrl = `${baseUrl}${id}.ics`;
    const icsPayload = buildIcsEvent(id, draft);

    const response = await icloudFetch(objectUrl, {
      method: "PUT",
      headers: {
        Authorization: authHeader,
        "Content-Type": "text/calendar; charset=utf-8"
      },
      body: icsPayload
    });

    if (!response.ok) {
      throw new Error(`iCloud create event failed with status ${response.status}`);
    }

    created.push({
      id,
      provider: "icloud",
      title: draft.title,
      description: draft.description,
      location: draft.location,
      startISO: draft.startISO,
      endISO: draft.endISO,
      allDay: draft.allDay
    });
  }

  return created;
}
