import { localDate, WEEKDAY_TO_RRULE_DAY, WEEKDAYS_FROM_SUNDAY } from "@/lib/time/zone";
import type { RecurrenceRule, Weekday } from "@/lib/types";

function formatUtcStamp(date: Date): string {
  return date.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
}

/** Moves a weekday by whole days, e.g. shiftWeekday("monday", 1) === "tuesday". */
export function shiftWeekday(weekday: Weekday, days: number): Weekday {
  const index = WEEKDAYS_FROM_SUNDAY.indexOf(weekday);
  return WEEKDAYS_FROM_SUNDAY[(((index + days) % 7) + 7) % 7];
}

/**
 * RFC 5545 RRULE value (without the "RRULE:" prefix), shared by Google and iCloud.
 * - weekdayFallback: BYDAY for weekly rules without byWeekday (the series start's weekday).
 * - weekdayShift: added to every BYDAY, for when DTSTART is written in a different zone than byWeekday.
 * - untilAsDate: all-day series need a DATE-valued UNTIL (the local date in timeZone).
 */
export function buildRRule(
  recurrence: RecurrenceRule,
  options: { weekdayFallback: Weekday; weekdayShift?: number; untilAsDate?: boolean; timeZone?: string }
): string {
  const parts: string[] = [`FREQ=${recurrence.frequency.toUpperCase()}`];

  if (recurrence.interval && recurrence.interval > 1) {
    parts.push(`INTERVAL=${recurrence.interval}`);
  }

  if (recurrence.frequency === "weekly") {
    const weekdays = recurrence.byWeekday?.length ? recurrence.byWeekday : [options.weekdayFallback];
    const byDay = weekdays.map((weekday) => WEEKDAY_TO_RRULE_DAY[shiftWeekday(weekday, options.weekdayShift ?? 0)]);
    parts.push(`BYDAY=${Array.from(new Set(byDay)).join(",")}`);
  }

  if (recurrence.count && recurrence.count > 0) {
    parts.push(`COUNT=${recurrence.count}`);
  } else if (recurrence.untilISO) {
    const until = new Date(recurrence.untilISO);
    parts.push(`UNTIL=${options.untilAsDate ? localDate(until, options.timeZone ?? "UTC").replace(/-/g, "") : formatUtcStamp(until)}`);
  }

  return parts.join(";");
}
