import { getICloudCredentials, type ICloudCredentials } from "@/lib/auth/providerStore";
import { fetchWithTimeout } from "@/lib/security/http";
import { assertSafeOutboundUrl, icloudUrlPolicy } from "@/lib/security/netGuard";
import { createEach } from "@/lib/calendar/errors";
import { buildRRule } from "@/lib/calendar/rrule";
import { daysBetween, localDate, localWeekday, zonedToUtc } from "@/lib/time/zone";
import type { CalendarEvent, EventDraft, ProviderCalendar, RecurrenceRule } from "@/lib/types";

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

/**
 * DTSTART is written in UTC, so the series is expanded on UTC weekdays. byWeekday is local to the user's zone:
 * shift it by however many days the start's UTC date differs from its local date. (A UTC DTSTART does not follow
 * DST; see ARCHITECTURE.md.)
 */
function buildIcsRRule(draft: EventDraft & { recurrence: RecurrenceRule }, timeZone: string): string {
  const start = new Date(draft.startISO);
  const zone = draft.allDay ? "UTC" : timeZone;
  const shift = daysBetween(localDate(start, zone), start.toISOString().slice(0, 10));
  return `RRULE:${buildRRule(draft.recurrence, {
    weekdayFallback: localWeekday(start, zone),
    weekdayShift: shift,
    untilAsDate: draft.allDay,
    timeZone
  })}`;
}

/** RFC 5545 line folding: at most 75 octets per line, continuation lines start with a space. */
function foldLine(line: string): string {
  if (Buffer.byteLength(line, "utf8") <= 75) return line;
  const parts: string[] = [];
  let current = "";
  let limit = 75;
  for (const char of line) {
    if (Buffer.byteLength(current + char, "utf8") > limit) {
      parts.push(current);
      current = "";
      limit = 74; // the leading space counts
    }
    current += char;
  }
  parts.push(current);
  return parts.join("\r\n ");
}

export function buildIcsEvent(eventId: string, draft: EventDraft, timeZone = "UTC"): string {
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
    lines.push(buildIcsRRule({ ...draft, recurrence: draft.recurrence }, timeZone));
  }

  if (draft.description) {
    lines.push(`DESCRIPTION:${escapeIcsText(draft.description)}`);
  }

  if (draft.location) {
    lines.push(`LOCATION:${escapeIcsText(draft.location)}`);
  }

  lines.push("END:VEVENT", "END:VCALENDAR", "");
  return lines.map(foldLine).join("\r\n");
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

function parseIcsDate(rawValue: string, params: string[]): { iso: string; allDay: boolean } {
  const hasDateOnlyParam = params.some((part) => part.toUpperCase() === "VALUE=DATE");
  if (hasDateOnlyParam || /^\d{8}$/.test(rawValue)) {
    const y = Number(rawValue.slice(0, 4));
    const m = Number(rawValue.slice(4, 6));
    const d = Number(rawValue.slice(6, 8));
    const date = new Date(Date.UTC(y, m - 1, d, 0, 0, 0));
    return { iso: date.toISOString(), allDay: true };
  }

  const date = `${rawValue.slice(0, 4)}-${rawValue.slice(4, 6)}-${rawValue.slice(6, 8)}`;
  const time = `${rawValue.slice(9, 11)}:${rawValue.slice(11, 13)}:${rawValue.slice(13, 15)}`;
  const tzid = params.find((part) => part.toUpperCase().startsWith("TZID="))?.slice(5).replace(/^"|"$/g, "");
  if (!rawValue.endsWith("Z") && tzid && isKnownTimeZone(tzid)) {
    return { iso: zonedToUtc(date, time, tzid).toISOString(), allDay: false };
  }
  // UTC ("Z"), floating or an unknown TZID: read as UTC.
  return { iso: new Date(`${date}T${time}Z`).toISOString(), allDay: false };
}

function isKnownTimeZone(timeZone: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone });
    return true;
  } catch {
    return false;
  }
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
  let uid = crypto.randomUUID();
  let recurrenceId: string | undefined;
  let title = "Untitled";
  let description: string | undefined;
  let location: string | undefined;
  let startISO = new Date().toISOString();
  let endISO = new Date().toISOString();
  let allDay = false;

  const reset = () => {
    uid = crypto.randomUUID();
    recurrenceId = undefined;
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
          // Expanded instances of one series share a UID; RECURRENCE-ID tells them apart.
          id: recurrenceId ? `${uid}:${recurrenceId}` : uid,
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
        uid = unescapeIcsText(rawValue).replace(/@.*$/, "") || uid;
        break;
      }
      case "RECURRENCE-ID": {
        recurrenceId = rawValue;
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
        const parsed = parseIcsDate(rawValue, params);
        startISO = parsed.iso;
        allDay = parsed.allDay;
        break;
      }
      case "DTEND": {
        const parsed = parseIcsDate(rawValue, params);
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
    "    <c:calendar-data>",
    // Server-side expansion returns each occurrence of recurring events (in UTC) inside the range.
    `      <c:expand start="${start}" end="${end}"/>`,
    "    </c:calendar-data>",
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

export async function createICloudEvents(drafts: EventDraft[], calendarUrl?: string, timeZone = "UTC"): Promise<CalendarEvent[]> {
  if (!drafts.length) {
    return [];
  }

  const credentials = getRequiredCredentials();
  const baseUrl = ensureTrailingSlash(calendarUrl ?? credentials.calendarUrl);
  const authHeader = buildBasicAuthHeader(credentials.appleId, credentials.appPassword);

  return createEach("icloud", drafts, async (draft) => {
    const id = crypto.randomUUID();
    const objectUrl = `${baseUrl}${id}.ics`;
    const icsPayload = buildIcsEvent(id, draft, timeZone);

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

    return {
      id,
      provider: "icloud",
      title: draft.title,
      description: draft.description,
      location: draft.location,
      startISO: draft.startISO,
      endISO: draft.endISO,
      allDay: draft.allDay
    };
  });
}
