import { describe, expect, it } from "vitest";
import { contextEventsForPlan, describeDraftTime, toFullCalendarEvent, upcomingEvents } from "@/lib/ui/calendarView";
import { contextEventSchema } from "@/lib/security/schemas";
import type { CalendarEvent } from "@/lib/types";

const NOW = new Date("2026-10-19T12:00:00.000Z");
const event = (id: string, startISO: string, extra: Partial<CalendarEvent> = {}): CalendarEvent => ({
  id,
  provider: "google",
  title: `Event ${id}`,
  startISO,
  endISO: new Date(new Date(startISO).valueOf() + 3_600_000).toISOString(),
  ...extra
});

describe("contextEventsForPlan", () => {
  it("sends at most 100 upcoming events with fields the plan API accepts", () => {
    const past = Array.from({ length: 50 }, (_, i) => event(`p${i}`, new Date(NOW.valueOf() - (i + 2) * 3_600_000).toISOString()));
    const future = Array.from({ length: 300 }, (_, i) =>
      event(`f${i}`, new Date(NOW.valueOf() + (300 - i) * 3_600_000).toISOString(), { description: "d".repeat(5000), title: "t".repeat(500) })
    );
    const out = contextEventsForPlan([...past, ...future], NOW);
    expect(out).toHaveLength(100);
    expect(out.every((e) => new Date(e.endISO) >= NOW)).toBe(true);
    expect(out[0].startISO < out[99].startISO).toBe(true);
    for (const item of out) expect(contextEventSchema.safeParse(item).success).toBe(true);
  });
});

describe("toFullCalendarEvent", () => {
  it("renders all-day events as all-day on their calendar date", () => {
    const out = toFullCalendarEvent(event("a", "2026-10-21T00:00:00.000Z", { allDay: true, endISO: "2026-10-22T00:00:00.000Z" }));
    expect(out).toMatchObject({ allDay: true, start: "2026-10-21", end: "2026-10-22" });
  });
  it("keeps timed events as instants", () => {
    const out = toFullCalendarEvent(event("b", "2026-10-21T16:00:00.000Z"));
    expect(out).toMatchObject({ allDay: false, start: "2026-10-21T16:00:00.000Z" });
  });
});

describe("upcomingEvents", () => {
  it("lists events that have not ended yet, soonest first", () => {
    const out = upcomingEvents([event("late", "2026-10-25T10:00:00.000Z"), event("old", "2026-10-01T10:00:00.000Z"), event("soon", "2026-10-20T10:00:00.000Z")], NOW, 2);
    expect(out.map((e) => e.id)).toEqual(["soon", "late"]);
  });
});

describe("describeDraftTime", () => {
  it("shows dates only for all-day items (exclusive end)", () => {
    const text = describeDraftTime({ allDay: true, startISO: "2026-10-21T00:00:00.000Z", endISO: "2026-10-23T00:00:00.000Z" }, "en-US");
    expect(text).toMatch(/Oct 21/);
    expect(text).toMatch(/Oct 22/);
    expect(text).toMatch(/all day/);
  });
  it("shows a single date for one-day all-day items", () => {
    expect(describeDraftTime({ allDay: true, startISO: "2026-10-21T00:00:00.000Z", endISO: "2026-10-22T00:00:00.000Z" }, "en-US")).not.toMatch(/Oct 22/);
  });
});
