import type { CalendarEvent, CalendarProvider, DraftConflict } from "@/lib/types";
import type { ExpandedDraftOccurrence } from "@/lib/scheduling/recurrence";
import { zonedToUtc } from "@/lib/time/zone";

export type ProviderScopedOccurrence = {
  provider: CalendarProvider;
  sourceDraftIndex: number;
  occurrenceIndex: number;
  title: string;
  description?: string;
  location?: string;
  startISO: string;
  endISO: string;
  allDay?: boolean;
};

type Interval = { startISO: string; endISO: string; allDay?: boolean };

/** All-day items are stored as UTC-midnight dates; they block the user's local day, not the UTC day. */
function bounds(interval: Interval, timeZone: string): [number, number] {
  if (interval.allDay) {
    return [
      zonedToUtc(interval.startISO.slice(0, 10), "00:00:00", timeZone).valueOf(),
      zonedToUtc(interval.endISO.slice(0, 10), "00:00:00", timeZone).valueOf()
    ];
  }
  return [new Date(interval.startISO).valueOf(), new Date(interval.endISO).valueOf()];
}

function intervalsOverlap(a: Interval, b: Interval, timeZone: string): boolean {
  const [aStart, aEnd] = bounds(a, timeZone);
  const [bStart, bEnd] = bounds(b, timeZone);

  if (!Number.isFinite(aStart) || !Number.isFinite(aEnd) || !Number.isFinite(bStart) || !Number.isFinite(bEnd)) {
    return false;
  }

  return aStart < bEnd && bStart < aEnd;
}

export function toProviderScopedOccurrences(
  expandedDrafts: ExpandedDraftOccurrence[],
  selectedProviders: CalendarProvider[]
): ProviderScopedOccurrence[] {
  return expandedDrafts.flatMap((draft) => {
    const targets = draft.providerTargets?.length ? draft.providerTargets : selectedProviders;
    const filteredTargets = targets.filter((provider) => selectedProviders.includes(provider));

    return filteredTargets.map((provider) => ({
      provider,
      sourceDraftIndex: draft.sourceDraftIndex,
      occurrenceIndex: draft.occurrenceIndex,
      title: draft.title,
      description: draft.description,
      location: draft.location,
      startISO: draft.startISO,
      endISO: draft.endISO,
      allDay: draft.allDay
    }));
  });
}

export function findDraftConflicts(
  draftOccurrences: ProviderScopedOccurrence[],
  existingEvents: CalendarEvent[],
  timeZone = "UTC"
): DraftConflict[] {
  const conflicts: DraftConflict[] = [];

  for (const draftOccurrence of draftOccurrences) {
    const sameProviderEvents = existingEvents.filter((event) => event.provider === draftOccurrence.provider);

    for (const existingEvent of sameProviderEvents) {
      if (!intervalsOverlap(draftOccurrence, existingEvent, timeZone)) {
        continue;
      }

      conflicts.push({
        draftIndex: draftOccurrence.sourceDraftIndex,
        occurrenceIndex: draftOccurrence.occurrenceIndex,
        provider: draftOccurrence.provider,
        draftTitle: draftOccurrence.title,
        draftStartISO: draftOccurrence.startISO,
        draftEndISO: draftOccurrence.endISO,
        conflictingEventId: existingEvent.id,
        conflictingTitle: existingEvent.title,
        conflictingStartISO: existingEvent.startISO,
        conflictingEndISO: existingEvent.endISO
      });
    }
  }

  return conflicts;
}

export function conflictKey(conflict: DraftConflict): string {
  return `${conflict.provider}:${conflict.draftIndex}:${conflict.occurrenceIndex}`;
}

export function occurrenceKey(occurrence: ProviderScopedOccurrence): string {
  return `${occurrence.provider}:${occurrence.sourceDraftIndex}:${occurrence.occurrenceIndex}`;
}
