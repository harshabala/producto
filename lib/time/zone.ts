import type { Weekday } from "@/lib/types";

/** Weekdays indexed like Date#getUTCDay (0 = Sunday). */
export const WEEKDAYS_FROM_SUNDAY: Weekday[] = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];

export const WEEKDAY_TO_RRULE_DAY: Record<Weekday, string> = {
  monday: "MO",
  tuesday: "TU",
  wednesday: "WE",
  thursday: "TH",
  friday: "FR",
  saturday: "SA",
  sunday: "SU"
};

type ZonedParts = { year: number; month: number; day: number; hour: number; minute: number; second: number };

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatterFor(timeZone: string): Intl.DateTimeFormat {
  let formatter = formatters.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit"
    });
    formatters.set(timeZone, formatter);
  }
  return formatter;
}

function zonedParts(instant: Date, timeZone: string): ZonedParts {
  const values: Record<string, number> = {};
  for (const part of formatterFor(timeZone).formatToParts(instant)) {
    if (part.type !== "literal") values[part.type] = Number(part.value);
  }
  return {
    year: values.year,
    month: values.month,
    day: values.day,
    hour: values.hour === 24 ? 0 : values.hour,
    minute: values.minute,
    second: values.second
  };
}

const pad = (value: number, length = 2) => value.toString().padStart(length, "0");

/** Offset of the zone from UTC at the given instant, in minutes (e.g. -420 for PDT). */
export function offsetMinutes(instant: Date, timeZone: string): number {
  const p = zonedParts(instant, timeZone);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return Math.round((asUtc - Math.floor(instant.valueOf() / 1000) * 1000) / 60_000);
}

export function formatOffset(minutes: number): string {
  const sign = minutes < 0 ? "-" : "+";
  const abs = Math.abs(minutes);
  return `${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`;
}

/** The instant at which the wall clock in `timeZone` shows `date` (YYYY-MM-DD) and `time` (HH:mm[:ss]). */
export function zonedToUtc(date: string, time: string, timeZone: string): Date {
  const [year, month, day] = date.split("-").map(Number);
  const [hour, minute, second = 0] = time.split(":").map(Number);
  const wall = Date.UTC(year, month - 1, day, hour, minute, second);
  // Two passes settle the offset, including across a DST transition.
  let guess = wall - offsetMinutes(new Date(wall), timeZone) * 60_000;
  guess = wall - offsetMinutes(new Date(guess), timeZone) * 60_000;
  return new Date(guess);
}

/** Local calendar date (YYYY-MM-DD) of the instant in the zone. */
export function localDate(instant: Date, timeZone: string): string {
  const p = zonedParts(instant, timeZone);
  return `${pad(p.year, 4)}-${pad(p.month)}-${pad(p.day)}`;
}

/** Local wall-clock time without offset (YYYY-MM-DDTHH:mm:ss), as Google and Microsoft Graph expect next to a zone name. */
export function localWallClock(instant: Date, timeZone: string): string {
  const p = zonedParts(instant, timeZone);
  return `${pad(p.year, 4)}-${pad(p.month)}-${pad(p.day)}T${pad(p.hour)}:${pad(p.minute)}:${pad(p.second)}`;
}

export function localTime(instant: Date, timeZone: string): string {
  return localWallClock(instant, timeZone).slice(11);
}

export function weekdayOfDate(date: string): Weekday {
  const [year, month, day] = date.split("-").map(Number);
  return WEEKDAYS_FROM_SUNDAY[new Date(Date.UTC(year, month - 1, day)).getUTCDay()];
}

export function localWeekday(instant: Date, timeZone: string): Weekday {
  return weekdayOfDate(localDate(instant, timeZone));
}

/** Calendar arithmetic on YYYY-MM-DD strings. */
export function addDaysToDate(date: string, days: number): string {
  const [year, month, day] = date.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}

/** Whole days from date a to date b (YYYY-MM-DD). */
export function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
}

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
const LOCAL_DATE_TIME = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2}(?::\d{2})?)(?:\.\d+)?$/;

export function isDateOnly(value: string): boolean {
  return DATE_ONLY.test(value.trim());
}

/**
 * Parses a model- or user-supplied date-time. Values with an explicit offset or Z keep it; values without
 * one are the user's wall clock in `timeZone` (never the server's zone); a bare date is local midnight.
 */
export function parseInZone(value: string, timeZone: string): Date | null {
  const raw = value.trim();
  if (DATE_ONLY.test(raw)) return zonedToUtc(raw, "00:00:00", timeZone);
  const local = LOCAL_DATE_TIME.exec(raw);
  if (local) return zonedToUtc(local[1], local[2], timeZone);
  const parsed = new Date(raw);
  return Number.isFinite(parsed.valueOf()) ? parsed : null;
}

/** One line for the model: the user's current local date, weekday, time and UTC offset. */
export function describeNow(timeZone: string, now = new Date()): string {
  const date = localDate(now, timeZone);
  const weekday = localWeekday(now, timeZone);
  const time = localTime(now, timeZone).slice(0, 5);
  const offset = formatOffset(offsetMinutes(now, timeZone));
  const day = weekday.charAt(0).toUpperCase() + weekday.slice(1);
  return `Current local date and time: ${day} ${date} ${time} (${timeZone}, UTC${offset}).`;
}
