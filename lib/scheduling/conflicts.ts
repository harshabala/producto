import type { CalendarEvent, CalendarProvider, DraftConflict } from "@/lib/types";
import type { ExpandedDraftOccurrence } from "@/lib/scheduling/recurrence";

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

function intervalsOverlap(aStartISO: string, aEndISO: string, bStartISO: string, bEndISO: string): boolean {
  const aStart = new Date(aStartISO).valueOf();
  const aEnd = new Date(aEndISO).valueOf();
  const bStart = new Date(bStartISO).valueOf();
  const bEnd = new Date(bEndISO).valueOf();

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
  existingEvents: CalendarEvent[]
): DraftConflict[] {
  const conflicts: DraftConflict[] = [];

  for (const draftOccurrence of draftOccurrences) {
    const sameProviderEvents = existingEvents.filter((event) => event.provider === draftOccurrence.provider);

    for (const existingEvent of sameProviderEvents) {
      if (!intervalsOverlap(draftOccurrence.startISO, draftOccurrence.endISO, existingEvent.startISO, existingEvent.endISO)) {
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
