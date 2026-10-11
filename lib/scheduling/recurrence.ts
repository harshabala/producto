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

function startOfWeekMonday(date: Date): Date {
  const result = new Date(date);
  const weekday = (result.getUTCDay() + 6) % 7;
  result.setUTCDate(result.getUTCDate() - weekday);
  result.setUTCHours(0, 0, 0, 0);
  return result;
}

function addDays(base: Date, days: number): Date {
  const value = new Date(base);
  value.setUTCDate(value.getUTCDate() + days);
  return value;
}

function withTimeFrom(reference: Date, dateOnly: Date): Date {
  const value = new Date(dateOnly);
  value.setUTCHours(reference.getUTCHours(), reference.getUTCMinutes(), reference.getUTCSeconds(), reference.getUTCMilliseconds());
  return value;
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

function isDateFinite(value: Date): boolean {
  return Number.isFinite(value.valueOf());
}

function expandDaily(
  draft: EventDraft,
  sourceDraftIndex: number,
  maxOccurrences: number,
  recurrence: RecurrenceRule
): ExpandedDraftOccurrence[] {
  const start = new Date(draft.startISO);
  const end = new Date(draft.endISO);

  if (!isDateFinite(start) || !isDateFinite(end) || end <= start) {
    return expandNonRecurringDraft(draft, sourceDraftIndex);
  }

  const durationMs = end.getTime() - start.getTime();
  const intervalDays = clampInteger(recurrence.interval, 1, 1, 60);
  const countLimit = recurrence.count ? clampInteger(recurrence.count, recurrence.count, 1, maxOccurrences) : undefined;
  const until = recurrence.untilISO ? new Date(recurrence.untilISO) : null;

  const expanded: ExpandedDraftOccurrence[] = [];

  for (let i = 0; i < maxOccurrences; i += 1) {
    const occurrenceStart = addDays(start, i * intervalDays);

    if (until && occurrenceStart > until) {
      break;
    }

    expanded.push({
      ...draft,
      recurrence: undefined,
      startISO: occurrenceStart.toISOString(),
      endISO: new Date(occurrenceStart.getTime() + durationMs).toISOString(),
      sourceDraftIndex,
      occurrenceIndex: expanded.length,
      recurrenceSource: recurrence
    });

    if (countLimit && expanded.length >= countLimit) {
      break;
    }

    if (!countLimit && !until && expanded.length >= maxOccurrences) {
      break;
    }
  }

  return expanded.length ? expanded : expandNonRecurringDraft(draft, sourceDraftIndex);
}

function draftWeekdayIndex(start: Date): number {
  return (start.getUTCDay() + 6) % 7;
}

function normalizeWeekdays(recurrence: RecurrenceRule, start: Date): number[] {
  if (!recurrence.byWeekday?.length) {
    return [draftWeekdayIndex(start)];
  }

  const unique = new Set(recurrence.byWeekday.map((weekday) => WEEKDAY_TO_INDEX[weekday]));
  return Array.from(unique.values()).sort((a, b) => a - b);
}

function expandWeekly(
  draft: EventDraft,
  sourceDraftIndex: number,
  maxOccurrences: number,
  recurrence: RecurrenceRule
): ExpandedDraftOccurrence[] {
  const start = new Date(draft.startISO);
  const end = new Date(draft.endISO);

  if (!isDateFinite(start) || !isDateFinite(end) || end <= start) {
    return expandNonRecurringDraft(draft, sourceDraftIndex);
  }

  const durationMs = end.getTime() - start.getTime();
  const intervalWeeks = clampInteger(recurrence.interval, 1, 1, 52);
  const countLimit = recurrence.count ? clampInteger(recurrence.count, recurrence.count, 1, maxOccurrences) : undefined;
  const until = recurrence.untilISO ? new Date(recurrence.untilISO) : null;
  const weekdays = normalizeWeekdays(recurrence, start);

  const baseWeek = startOfWeekMonday(start);
  const expanded: ExpandedDraftOccurrence[] = [];

  for (let cycle = 0; cycle < maxOccurrences * 2; cycle += 1) {
    const weekStart = addDays(baseWeek, cycle * intervalWeeks * 7);

    for (const weekdayIndex of weekdays) {
      const dayInWeek = addDays(weekStart, weekdayIndex);
      const occurrenceStart = withTimeFrom(start, dayInWeek);

      if (occurrenceStart < start) {
        continue;
      }

      if (until && occurrenceStart > until) {
        continue;
      }

      expanded.push({
        ...draft,
        recurrence: undefined,
        startISO: occurrenceStart.toISOString(),
        endISO: new Date(occurrenceStart.getTime() + durationMs).toISOString(),
        sourceDraftIndex,
        occurrenceIndex: expanded.length,
        recurrenceSource: recurrence
      });

      if (countLimit && expanded.length >= countLimit) {
        return expanded;
      }

      if (expanded.length >= maxOccurrences) {
        return expanded;
      }
    }

    if (until && weekStart > addDays(until, 7)) {
      break;
    }

    if (!countLimit && !until && expanded.length >= maxOccurrences) {
      break;
    }
  }

  return expanded.length ? expanded : expandNonRecurringDraft(draft, sourceDraftIndex);
}

function expandDraft(draft: EventDraft, sourceDraftIndex: number, maxOccurrences: number): ExpandedDraftOccurrence[] {
  const recurrence = draft.recurrence;

  if (!recurrence) {
    return expandNonRecurringDraft(draft, sourceDraftIndex);
  }

  if (recurrence.frequency === "daily") {
    return expandDaily(draft, sourceDraftIndex, maxOccurrences, recurrence);
  }

  if (recurrence.frequency === "weekly") {
    return expandWeekly(draft, sourceDraftIndex, maxOccurrences, recurrence);
  }

  return expandNonRecurringDraft(draft, sourceDraftIndex);
}

export function expandRecurringDrafts(
  drafts: EventDraft[],
  options?: {
    maxOccurrencesPerDraft?: number;
  }
): ExpandedDraftOccurrence[] {
  const maxOccurrencesPerDraft = clampInteger(options?.maxOccurrencesPerDraft, 60, 1, 200);

  return drafts.flatMap((draft, index) => expandDraft(draft, index, maxOccurrencesPerDraft));
}
