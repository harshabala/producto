import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearICloudCredentials, clearOAuthTokens, setICloudCredentials, setOAuthTokens } from "@/lib/auth/providerStore";
import type { EventDraft } from "@/lib/types";

// CalDAV requests resolve DNS through the SSRF guard; keep tests offline.
vi.mock("node:dns/promises", () => ({ lookup: vi.fn(async () => [{ address: "17.0.0.1", family: 4 }]) }));

const fetchMock = vi.fn();
const LA = "America/Los_Angeles";
// Monday 2026-10-19 18:30 PDT == Tuesday 01:30 UTC.
const weekly: EventDraft = {
  title: "Class",
  startISO: "2026-10-20T01:30:00.000Z",
  endISO: "2026-10-20T02:30:00.000Z",
  recurrence: { frequency: "weekly", byWeekday: ["monday"], count: 4 },
  providerTargets: ["google"]
};
const allDay: EventDraft = {
  title: "Holiday",
  allDay: true,
  startISO: "2026-10-21T00:00:00.000Z",
  endISO: "2026-10-22T00:00:00.000Z",
  providerTargets: ["google"]
};

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const sentBody = (call: unknown[]) => JSON.parse(String((call[1] as RequestInit).body));

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  setOAuthTokens("google", { accessToken: "g", refreshToken: "r", expiresAt: Date.now() + 3_600_000 });
  setOAuthTokens("outlook", { accessToken: "o", refreshToken: "r", expiresAt: Date.now() + 3_600_000 });
  setICloudCredentials({ appleId: "a@b.com", appPassword: "pw-pw-pw-pw", calendarUrl: "https://caldav.icloud.com/1/calendars/home/" });
});
afterEach(() => {
  vi.unstubAllGlobals();
  clearOAuthTokens("google");
  clearOAuthTokens("outlook");
  clearICloudCredentials();
});

describe("Google Calendar", () => {
  it("creates recurring events in the user's timezone with local weekdays", async () => {
    fetchMock.mockResolvedValue(json({ id: "e1", summary: "Class", start: { dateTime: weekly.startISO }, end: { dateTime: weekly.endISO } }));
    const { createGoogleEvents } = await import("@/lib/calendar/providers/google");
    await createGoogleEvents([weekly], "primary", LA);
    const body = sentBody(fetchMock.mock.calls[0]);
    expect(body.start).toEqual({ dateTime: "2026-10-19T18:30:00", timeZone: LA });
    expect(body.end).toEqual({ dateTime: "2026-10-19T19:30:00", timeZone: LA });
    expect(body.recurrence).toEqual(["RRULE:FREQ=WEEKLY;BYDAY=MO;COUNT=4"]);
  });

  it("creates all-day events with dates and a date-form UNTIL", async () => {
    fetchMock.mockResolvedValue(json({ id: "e2", start: { date: "2026-10-21" }, end: { date: "2026-10-22" } }));
    const { createGoogleEvents } = await import("@/lib/calendar/providers/google");
    await createGoogleEvents([{ ...allDay, recurrence: { frequency: "daily", untilISO: "2026-10-30T06:59:59.000Z" } }], "primary", LA);
    const body = sentBody(fetchMock.mock.calls[0]);
    expect(body.start).toEqual({ date: "2026-10-21" });
    expect(body.end).toEqual({ date: "2026-10-22" });
    expect(body.recurrence[0]).toBe("RRULE:FREQ=DAILY;UNTIL=20261029");
  });

  it("follows nextPageToken when listing events", async () => {
    fetchMock
      .mockResolvedValueOnce(json({ items: [{ id: "a", summary: "A", start: { dateTime: "2026-10-20T10:00:00Z" }, end: { dateTime: "2026-10-20T11:00:00Z" } }], nextPageToken: "p2" }))
      .mockResolvedValueOnce(json({ items: [{ id: "b", summary: "B", start: { date: "2026-10-21" }, end: { date: "2026-10-22" } }] }));
    const { listGoogleEvents } = await import("@/lib/calendar/providers/google");
    const events = await listGoogleEvents({ timeMinISO: "2026-10-01T00:00:00Z", timeMaxISO: "2026-11-01T00:00:00Z" });
    expect(events.map((e) => e.id)).toEqual(["a", "b"]);
    expect(events[1]).toMatchObject({ allDay: true, startISO: "2026-10-21T00:00:00.000Z" });
    expect(new URL(String(fetchMock.mock.calls[1][0])).searchParams.get("pageToken")).toBe("p2");
    expect((fetchMock.mock.calls[0][1] as RequestInit).headers).toMatchObject({ Authorization: "Bearer g" });
  });

  it("reports the status code but never the response body on failure", async () => {
    fetchMock.mockResolvedValue(new Response("secret upstream detail", { status: 500 }));
    const { listGoogleEvents } = await import("@/lib/calendar/providers/google");
    await expect(listGoogleEvents({ timeMinISO: "2026-10-01T00:00:00Z", timeMaxISO: "2026-11-01T00:00:00Z" })).rejects.toThrow(/status 500$/);
  });

  it("lists only writable calendars, primary first", async () => {
    fetchMock.mockResolvedValue(
      json({
        items: [
          { id: "b", summary: "B", accessRole: "writer" },
          { id: "r", summary: "Read only", accessRole: "reader" },
          { id: "p", summary: "Main", accessRole: "owner", primary: true }
        ]
      })
    );
    const { listGoogleCalendars } = await import("@/lib/calendar/providers/google");
    expect((await listGoogleCalendars()).map((c) => c.id)).toEqual(["p", "b"]);
  });
});

describe("Outlook (Microsoft Graph)", () => {
  it("creates recurring events with local wall-clock time, local weekdays and the user's zone", async () => {
    fetchMock.mockResolvedValue(json({ id: "o1", subject: "Class", start: { dateTime: "2026-10-20T01:30:00.0000000", timeZone: "UTC" }, end: { dateTime: "2026-10-20T02:30:00.0000000", timeZone: "UTC" } }));
    const { createOutlookEvents } = await import("@/lib/calendar/providers/outlook");
    const [created] = await createOutlookEvents([{ ...weekly, providerTargets: ["outlook"] }], undefined, LA);
    const body = sentBody(fetchMock.mock.calls[0]);
    expect(body.start).toEqual({ dateTime: "2026-10-19T18:30:00", timeZone: LA });
    expect(body.recurrence.pattern).toMatchObject({ type: "weekly", daysOfWeek: ["monday"] });
    expect(body.recurrence.range).toMatchObject({ type: "numbered", numberOfOccurrences: 4, startDate: "2026-10-19", recurrenceTimeZone: LA });
    expect(created.startISO).toBe("2026-10-20T01:30:00.000Z");
  });

  it("creates all-day events at local midnight", async () => {
    fetchMock.mockResolvedValue(json({ id: "o2", isAllDay: true, start: { dateTime: "2026-10-21T00:00:00.0000000" }, end: { dateTime: "2026-10-22T00:00:00.0000000" } }));
    const { createOutlookEvents } = await import("@/lib/calendar/providers/outlook");
    await createOutlookEvents([{ ...allDay, providerTargets: ["outlook"] }], "cal-1", LA);
    const body = sentBody(fetchMock.mock.calls[0]);
    expect(body).toMatchObject({ isAllDay: true, start: { dateTime: "2026-10-21T00:00:00", timeZone: LA }, end: { dateTime: "2026-10-22T00:00:00", timeZone: LA } });
    expect(String(fetchMock.mock.calls[0][0])).toBe("https://graph.microsoft.com/v1.0/me/calendars/cal-1/events");
  });

  it("follows @odata.nextLink on Graph only", async () => {
    fetchMock
      .mockResolvedValueOnce(json({ value: [{ id: "1", subject: "A", start: { dateTime: "2026-10-20T10:00:00.0000000" }, end: { dateTime: "2026-10-20T11:00:00.0000000" } }], "@odata.nextLink": "https://graph.microsoft.com/v1.0/me/calendarView?$skip=1" }))
      .mockResolvedValueOnce(json({ value: [{ id: "2", subject: "B", start: { dateTime: "2026-10-21T10:00:00.0000000" }, end: { dateTime: "2026-10-21T11:00:00.0000000" } }], "@odata.nextLink": "https://evil.example/steal" }));
    const { listOutlookEvents } = await import("@/lib/calendar/providers/outlook");
    const events = await listOutlookEvents({ timeMinISO: "2026-10-01T00:00:00Z", timeMaxISO: "2026-11-01T00:00:00Z" });
    expect(events.map((e) => e.id)).toEqual(["1", "2"]);
    expect(events[0].startISO).toBe("2026-10-20T10:00:00.000Z");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls.every((call) => String(call[0]).startsWith("https://graph.microsoft.com/"))).toBe(true);
  });
});

describe("iCloud (CalDAV)", () => {
  const report = (ics: string) =>
    new Response(
      `<?xml version="1.0"?><d:multistatus xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><d:response><d:href>/1/calendars/home/x.ics</d:href><d:propstat><d:prop><c:calendar-data>${ics}</c:calendar-data></d:prop></d:propstat></d:response></d:multistatus>`,
      { status: 207 }
    );

  it("shifts BYDAY to the UTC weekday of a UTC DTSTART", async () => {
    const { buildIcsEvent } = await import("@/lib/calendar/providers/icloud");
    const lines = buildIcsEvent("id", { ...weekly, providerTargets: ["icloud"] }, LA).split("\r\n");
    expect(lines).toContain("DTSTART:20261020T013000Z");
    expect(lines).toContain("RRULE:FREQ=WEEKLY;BYDAY=TU;COUNT=4");
  });

  it("folds long lines to 75 octets", async () => {
    const { buildIcsEvent } = await import("@/lib/calendar/providers/icloud");
    const ics = buildIcsEvent("id", { ...allDay, description: "é".repeat(200), providerTargets: ["icloud"] });
    for (const line of ics.split("\r\n")) expect(Buffer.byteLength(line, "utf8")).toBeLessThanOrEqual(75);
    expect(ics).toContain("DTSTART;VALUE=DATE:20261021");
    expect(ics).toContain("DTEND;VALUE=DATE:20261022");
  });

  it("asks the server to expand recurrences and honours TZID times", async () => {
    fetchMock.mockResolvedValue(
      report(
        ["BEGIN:VCALENDAR", "BEGIN:VEVENT", "UID:abc@apple", "SUMMARY:Dentist", "DTSTART;TZID=America/Los_Angeles:20261021T090000", "DTEND;TZID=America/Los_Angeles:20261021T100000", "END:VEVENT", "END:VCALENDAR"].join("\r\n")
      )
    );
    const { listICloudEvents } = await import("@/lib/calendar/providers/icloud");
    const [event] = await listICloudEvents({ timeMinISO: "2026-10-01T00:00:00Z", timeMaxISO: "2026-11-01T00:00:00Z" });
    expect(event).toMatchObject({ id: "abc", title: "Dentist", startISO: "2026-10-21T16:00:00.000Z", endISO: "2026-10-21T17:00:00.000Z" });
    const body = String((fetchMock.mock.calls[0][1] as RequestInit).body);
    expect(body).toContain('<c:expand start="20261001T000000Z" end="20261101T000000Z"/>');
  });

  it("gives expanded instances of one series distinct ids", async () => {
    const instance = (day: string) =>
      ["BEGIN:VEVENT", "UID:series@apple", `RECURRENCE-ID:202610${day}T160000Z`, "SUMMARY:Gym", `DTSTART:202610${day}T160000Z`, `DTEND:202610${day}T170000Z`, "END:VEVENT"].join("\r\n");
    fetchMock.mockResolvedValue(report(["BEGIN:VCALENDAR", instance("21"), instance("28"), "END:VCALENDAR"].join("\r\n")));
    const { listICloudEvents } = await import("@/lib/calendar/providers/icloud");
    const events = await listICloudEvents({ timeMinISO: "2026-10-01T00:00:00Z", timeMaxISO: "2026-11-01T00:00:00Z" });
    expect(events).toHaveLength(2);
    expect(new Set(events.map((e) => e.id)).size).toBe(2);
  });
});

describe("partial failure across providers", () => {
  it("returns what was created and which provider failed instead of throwing", async () => {
    fetchMock.mockImplementation(async (url: string) => {
      if (String(url).includes("googleapis")) return json({ id: "g1", summary: "Run", start: { dateTime: weekly.startISO }, end: { dateTime: weekly.endISO } });
      return new Response("{}", { status: 503 });
    });
    const { createEventsFromDrafts } = await import("@/lib/calendar/connectors");
    const result = await createEventsFromDrafts([{ ...weekly, recurrence: undefined, providerTargets: ["google", "outlook"] }], ["google", "outlook"], { timezone: LA });
    expect(result.events.map((e) => e.id)).toEqual(["g1"]);
    expect(result.failures).toEqual([{ provider: "outlook", created: 0 }]);
  });
});
