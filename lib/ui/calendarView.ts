import type { CalendarEvent } from "@/lib/types";

/** Matches the server's contextEventSchema limits so a busy calendar never makes /api/chat/plan reject the request. */
const MAX_CONTEXT_EVENTS = 100;
const MAX_TITLE = 200;
const MAX_ID = 256;

function hasNotEnded(event: CalendarEvent, now: Date): boolean {
  return new Date(event.endISO).valueOf() >= now.valueOf();
}

function byStart(a: CalendarEvent, b: CalendarEvent): number {
  return a.startISO.localeCompare(b.startISO);
}

export function upcomingEvents(events: CalendarEvent[], now = new Date(), limit = 50): CalendarEvent[] {
  return events.filter((event) => hasNotEnded(event, now)).sort(byStart).slice(0, limit);
}

/** The planner only needs what is coming up, and only titles and times (no descriptions or locations). */
export function contextEventsForPlan(events: CalendarEvent[], now = new Date()): CalendarEvent[] {
  return upcomingEvents(events, now, MAX_CONTEXT_EVENTS).map((event) => ({
    id: event.id.slice(0, MAX_ID),
    provider: event.provider,
    title: event.title.slice(0, MAX_TITLE),
    startISO: event.startISO,
    endISO: event.endISO,
    allDay: Boolean(event.allDay)
  }));
}

/** All-day events are stored as UTC-midnight dates; FullCalendar must get bare dates or it shifts them by the local offset. */
export function toFullCalendarEvent(event: CalendarEvent) {
  const allDay = Boolean(event.allDay);
  return {
    id: `${event.provider}-${event.id}-${event.startISO}`,
    title: event.title,
    start: allDay ? event.startISO.slice(0, 10) : event.startISO,
    end: allDay ? event.endISO.slice(0, 10) : event.endISO,
    allDay,
    extendedProps: { provider: event.provider }
  };
}

function formatDate(iso: string, locale?: string): string {
  return new Date(`${iso.slice(0, 10)}T12:00:00.000Z`).toLocaleDateString(locale, {
    timeZone: "UTC",
    weekday: "short",
    month: "short",
    day: "numeric"
  });
}

/** Human-readable time span in the viewer's locale and timezone. */
export function describeDraftTime(item: { startISO: string; endISO: string; allDay?: boolean }, locale?: string): string {
  if (item.allDay) {
    const lastDay = new Date(new Date(item.endISO).valueOf() - 86_400_000).toISOString();
    const first = formatDate(item.startISO, locale);
    const last = formatDate(lastDay, locale);
    return first === last || lastDay < item.startISO ? `${first}, all day` : `${first} – ${last}, all day`;
  }
  const start = new Date(item.startISO);
  const end = new Date(item.endISO);
  const sameDay = start.toDateString() === end.toDateString();
  const startText = start.toLocaleString(locale, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  const endText = sameDay
    ? end.toLocaleTimeString(locale, { hour: "numeric", minute: "2-digit" })
    : end.toLocaleString(locale, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  return `${startText} – ${endText}`;
}
