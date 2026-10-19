import { describe, expect, it } from "vitest";
import { findDraftConflicts, toProviderScopedOccurrences } from "@/lib/scheduling/conflicts";
import { expandRecurringDrafts } from "@/lib/scheduling/recurrence";
import { localWallClock, localWeekday } from "@/lib/time/zone";
import type { CalendarEvent, EventDraft } from "@/lib/types";

const LA = "America/Los_Angeles";
// Monday 2026-10-19 18:30 PDT == Tuesday 01:30 UTC. DST ends 2026-11-01.
const mondayEvening: EventDraft = {
  title: "Class",
  startISO: "2026-10-20T01:30:00.000Z",
  endISO: "2026-10-20T02:30:00.000Z",
  providerTargets: ["google"]
};

describe("recurrence expansion in the user's timezone", () => {
  it("weekly byWeekday uses local weekdays", () => {
    const out = expandRecurringDrafts([{ ...mondayEvening, recurrence: { frequency: "weekly", byWeekday: ["monday", "wednesday"], count: 4 } }], {
      timezone: LA
    });
    expect(out.map((o) => localWeekday(new Date(o.startISO), LA))).toEqual(["monday", "wednesday", "monday", "wednesday"]);
    expect(out.every((o) => localWallClock(new Date(o.startISO), LA).endsWith("18:30:00"))).toBe(true);
  });

  it("keeps the local wall-clock time across a DST change", () => {
    const out = expandRecurringDrafts([{ ...mondayEvening, recurrence: { frequency: "daily", count: 20 } }], { timezone: LA });
    expect(out).toHaveLength(20);
    for (const occurrence of out) {
      expect(localWallClock(new Date(occurrence.startISO), LA).slice(11)).toBe("18:30:00");
      expect(new Date(occurrence.endISO).valueOf() - new Date(occurrence.startISO).valueOf()).toBe(3_600_000);
    }
    // After DST ends the UTC hour moves by one.
    expect(out[19].startISO.slice(11, 16)).toBe("02:30");
  });

  it("without a timezone behaves as before (UTC)", () => {
    const out = expandRecurringDrafts([{ ...mondayEvening, recurrence: { frequency: "weekly", byWeekday: ["tuesday"], count: 2 } }]);
    expect(out.map((o) => o.startISO)).toEqual(["2026-10-20T01:30:00.000Z", "2026-10-27T01:30:00.000Z"]);
  });

  it("all-day recurrences stay on calendar dates", () => {
    const allDay: EventDraft = { title: "Off", allDay: true, startISO: "2026-10-23T00:00:00.000Z", endISO: "2026-10-24T00:00:00.000Z", providerTargets: ["google"] };
    const out = expandRecurringDrafts([{ ...allDay, recurrence: { frequency: "weekly", count: 3 } }], { timezone: LA });
    expect(out.map((o) => o.startISO.slice(0, 10))).toEqual(["2026-10-23", "2026-10-30", "2026-11-06"]);
  });
});

describe("conflicts with all-day events use the user's local day", () => {
  const allDayExisting: CalendarEvent = {
    id: "holiday",
    provider: "google",
    title: "Holiday",
    allDay: true,
    startISO: "2026-10-21T00:00:00.000Z",
    endISO: "2026-10-22T00:00:00.000Z"
  };
  const at = (startISO: string, endISO: string): EventDraft => ({ title: "x", startISO, endISO, providerTargets: ["google"] });

  it("flags a timed draft during the local all-day event", () => {
    // 2026-10-21 09:00 PDT
    const occ = toProviderScopedOccurrences(expandRecurringDrafts([at("2026-10-21T16:00:00.000Z", "2026-10-21T17:00:00.000Z")]), ["google"]);
    expect(findDraftConflicts(occ, [allDayExisting], LA)).toHaveLength(1);
  });

  it("does not flag the previous local evening that is already the next day in UTC", () => {
    // 2026-10-20 20:00 PDT == 2026-10-21 03:00 UTC
    const occ = toProviderScopedOccurrences(expandRecurringDrafts([at("2026-10-21T03:00:00.000Z", "2026-10-21T04:00:00.000Z")]), ["google"]);
    expect(findDraftConflicts(occ, [allDayExisting], LA)).toHaveLength(0);
  });
});
