import { describe, expect, it } from "vitest";
import {
  addDaysToDate,
  describeNow,
  localDate,
  localWallClock,
  localWeekday,
  parseInZone,
  zonedToUtc
} from "@/lib/time/zone";

describe("zonedToUtc", () => {
  it("converts wall-clock time in a zone to the right instant", () => {
    expect(zonedToUtc("2026-07-01", "09:00:00", "America/Los_Angeles").toISOString()).toBe("2026-07-01T16:00:00.000Z");
    expect(zonedToUtc("2026-12-01", "09:00:00", "America/Los_Angeles").toISOString()).toBe("2026-12-01T17:00:00.000Z");
    expect(zonedToUtc("2026-07-01", "09:00:00", "Asia/Kolkata").toISOString()).toBe("2026-07-01T03:30:00.000Z");
    expect(zonedToUtc("2026-07-01", "09:00:00", "UTC").toISOString()).toBe("2026-07-01T09:00:00.000Z");
  });

  it("handles the DST gap and overlap without throwing", () => {
    // 02:30 does not exist on 2026-03-08 in Los Angeles; it resolves to a nearby valid instant.
    const gap = zonedToUtc("2026-03-08", "02:30:00", "America/Los_Angeles");
    expect(Number.isFinite(gap.valueOf())).toBe(true);
    // 01:30 happens twice on 2026-11-01; either instant is acceptable.
    const overlap = zonedToUtc("2026-11-01", "01:30:00", "America/Los_Angeles").toISOString();
    expect(["2026-11-01T08:30:00.000Z", "2026-11-01T09:30:00.000Z"]).toContain(overlap);
  });
});

describe("local projections", () => {
  const instant = new Date("2026-10-20T01:30:00.000Z"); // Monday 18:30 in Los Angeles, Tuesday in UTC
  it("gives the local date, wall clock and weekday", () => {
    expect(localDate(instant, "America/Los_Angeles")).toBe("2026-10-19");
    expect(localWallClock(instant, "America/Los_Angeles")).toBe("2026-10-19T18:30:00");
    expect(localWeekday(instant, "America/Los_Angeles")).toBe("monday");
    expect(localWeekday(instant, "UTC")).toBe("tuesday");
  });

  it("adds calendar days across month ends", () => {
    expect(addDaysToDate("2026-01-31", 1)).toBe("2026-02-01");
    expect(addDaysToDate("2026-03-01", -1)).toBe("2026-02-28");
  });
});

describe("parseInZone", () => {
  it("keeps explicit offsets and treats offset-less times as the user's wall clock", () => {
    expect(parseInZone("2026-07-01T09:00:00Z", "Asia/Kolkata")?.toISOString()).toBe("2026-07-01T09:00:00.000Z");
    expect(parseInZone("2026-07-01T09:00:00-07:00", "UTC")?.toISOString()).toBe("2026-07-01T16:00:00.000Z");
    expect(parseInZone("2026-07-01T09:00:00", "America/New_York")?.toISOString()).toBe("2026-07-01T13:00:00.000Z");
    expect(parseInZone("2026-07-01T09:00", "America/New_York")?.toISOString()).toBe("2026-07-01T13:00:00.000Z");
    expect(parseInZone("2026-07-01", "America/New_York")?.toISOString()).toBe("2026-07-01T04:00:00.000Z");
    expect(parseInZone("not a date", "UTC")).toBeNull();
  });
});

describe("describeNow", () => {
  it("states the local date, weekday and offset for the model", () => {
    const text = describeNow("America/Los_Angeles", new Date("2026-10-20T01:30:00.000Z"));
    expect(text).toContain("2026-10-19");
    expect(text).toContain("Monday");
    expect(text).toContain("18:30");
    expect(text).toContain("-07:00");
  });
});
