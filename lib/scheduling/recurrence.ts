import { addDaysToDate, localDate, localTime, weekdayOfDate, zonedToUtc } from "@/lib/time/zone";
import type { EventDraft, RecurrenceRule, Weekday } from "@/lib/types";

export type ExpandedDraftOccurrence = EventDraft & {
  sourceDraftIndex: number;
  occurrenceIndex: number;
  recurrenceSource?: RecurrenceRule;
};

const WEEKDAY_TO_INDEX: Record<Weekday, number> = {
  monday: 0,
  tuesday: 1,
  wednesday: 2,
  thursday: 3,
  friday: 4,
  saturday: 5,
  sunday: 6
};

function clampInteger(value: number | undefined, fallback: number, min: number, max: number): number {
  const numeric = Number(value ?? fallback);
  if (!Number.isFinite(numeric)) {
    return fallback;
  }
  return Math.min(max, Math.max(min, Math.floor(numeric)));
}

function expandNonRecurringDraft(draft: EventDraft, sourceDraftIndex: number): ExpandedDraftOccurrence[] {
  return [
    {
      ...draft,
      sourceDraftIndex,
      occurrenceIndex: 0
    }
  ];
}

type Series = {
  draft: EventDraft;
  sourceDraftIndex: number;
  recurrence: RecurrenceRule;
  maxOccurrences: number;
  /** Zone whose wall clock the series follows; all-day drafts use UTC because their dates are stored as UTC midnight. */
  timeZone: string;
  start: Date;
  durationMs: number;
  startDate: string;
  startTime: string;
};

function makeSeries(
  draft: EventDraft,
  sourceDraftIndex: number,
  maxOccurrences: number,
  recurrence: RecurrenceRule,
  timeZone: string
): Series | null {
  const start = new Date(draft.startISO);
  const end = new Date(draft.endISO);
  if (!Number.isFinite(start.valueOf()) || !Number.isFinite(end.valueOf()) || end <= start) {
    return null;
  }
  const zone = draft.allDay ? "UTC" : timeZone;
  return {
    draft,
    sourceDraftIndex,
    recurrence,
    maxOccurrences,
    timeZone: zone,
    start,
    durationMs: end.getTime() - start.getTime(),
    startDate: localDate(start, zone),
    startTime: localTime(start, zone)
  };
}

function occurrence(series: Series, date: string, occurrenceIndex: number): ExpandedDraftOccurrence {
  const occurrenceStart = zonedToUtc(date, series.startTime, series.timeZone);
  return {
    ...series.draft,
    recurrence: undefined,
    startISO: occurrenceStart.toISOString(),
    endISO: new Date(occurrenceStart.getTime() + series.durationMs).toISOString(),
    sourceDraftIndex: series.sourceDraftIndex,
    occurrenceIndex,
    recurrenceSource: series.recurrence
  };
}

function limits(series: Series): { countLimit?: number; until: Date | null } {
  const { recurrence, maxOccurrences } = series;
  return {
    countLimit: recurrence.count ? clampInteger(recurrence.count, recurrence.count, 1, maxOccurrences) : undefined,
    until: recurrence.untilISO ? new Date(recurrence.untilISO) : null
  };
}

function expandDaily(series: Series): ExpandedDraftOccurrence[] {
  const intervalDays = clampInteger(series.recurrence.interval, 1, 1, 60);
  const { countLimit, until } = limits(series);
  const expanded: ExpandedDraftOccurrence[] = [];

  for (let i = 0; i < series.maxOccurrences; i += 1) {
    const next = occurrence(series, addDaysToDate(series.startDate, i * intervalDays), expanded.length);
    if (until && new Date(next.startISO) > until) {
      break;
    }
    expanded.push(next);
    if (countLimit && expanded.length >= countLimit) {
      break;
    }
  }

  return expanded;
}

function expandWeekly(series: Series): ExpandedDraftOccurrence[] {
  const { recurrence, maxOccurrences } = series;
  const intervalWeeks = clampInteger(recurrence.interval, 1, 1, 52);
  const { countLimit, until } = limits(series);
  const startIndex = WEEKDAY_TO_INDEX[weekdayOfDate(series.startDate)];
  const weekdays = recurrence.byWeekday?.length
    ? Array.from(new Set(recurrence.byWeekday.map((weekday) => WEEKDAY_TO_INDEX[weekday]))).sort((a, b) => a - b)
    : [startIndex];
  const baseWeekMonday = addDaysToDate(series.startDate, -startIndex);
  const expanded: ExpandedDraftOccurrence[] = [];

  for (let cycle = 0; cycle < maxOccurrences * 2; cycle += 1) {
    const weekStart = addDaysToDate(baseWeekMonday, cycle * intervalWeeks * 7);

    for (const weekdayIndex of weekdays) {
      const next = occurrence(series, addDaysToDate(weekStart, weekdayIndex), expanded.length);
      const nextStart = new Date(next.startISO);
      if (nextStart < series.start || (until && nextStart > until)) {
        continue;
      }
      expanded.push(next);
      if ((countLimit && expanded.length >= countLimit) || expanded.length >= maxOccurrences) {
        return expanded;
      }
    }

    if (until && zonedToUtc(weekStart, "00:00:00", series.timeZone) > until) {
      break;
    }
  }

  return expanded;
}

function expandDraft(draft: EventDraft, sourceDraftIndex: number, maxOccurrences: number, timeZone: string): ExpandedDraftOccurrence[] {
  const recurrence = draft.recurrence;
  if (!recurrence) {
    return expandNonRecurringDraft(draft, sourceDraftIndex);
  }

  const series = makeSeries(draft, sourceDraftIndex, maxOccurrences, recurrence, timeZone);
  if (!series) {
    return expandNonRecurringDraft(draft, sourceDraftIndex);
  }

  const expanded = recurrence.frequency === "weekly" ? expandWeekly(series) : expandDaily(series);
  return expanded.length ? expanded : expandNonRecurringDraft(draft, sourceDraftIndex);
}

/**
 * Expands recurring drafts into single occurrences for conflict checks. Occurrences follow the wall clock and
 * weekdays of `timezone` (the zone the plan was made in), so they stay at the same local time across DST.
 */
export function expandRecurringDrafts(
  drafts: EventDraft[],
  options?: {
    maxOccurrencesPerDraft?: number;
    timezone?: string;
  }
): ExpandedDraftOccurrence[] {
  const maxOccurrencesPerDraft = clampInteger(options?.maxOccurrencesPerDraft, 60, 1, 200);
  const timeZone = options?.timezone ?? "UTC";

  return drafts.flatMap((draft, index) => expandDraft(draft, index, maxOccurrencesPerDraft, timeZone));
}
