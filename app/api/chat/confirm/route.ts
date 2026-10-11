import { NextResponse } from "next/server";
import { z } from "zod";
import { createEventsFromDrafts, getEventsForProviders } from "@/lib/calendar/connectors";
import { conflictKey, findDraftConflicts, occurrenceKey, toProviderScopedOccurrences } from "@/lib/scheduling/conflicts";
import { expandRecurringDrafts } from "@/lib/scheduling/recurrence";
import { getPlan } from "@/lib/store/runtimeStore";

const requestSchema = z.object({
  planId: z.string().min(1),
  providers: z.array(z.enum(["google", "outlook", "icloud"])).min(1),
  conflictStrategy: z.enum(["abort", "skip", "force"]).default("abort")
});

export async function POST(request: Request) {
  try {
    const body = requestSchema.parse(await request.json());
    const plan = getPlan(body.planId);

    if (!plan) {
      return NextResponse.json({ error: "Plan not found or expired" }, { status: 404 });
    }

    const expandedDrafts = expandRecurringDrafts(plan.drafts, { maxOccurrencesPerDraft: 120 });
    const providerScoped = toProviderScopedOccurrences(expandedDrafts, body.providers);
    const existingEvents = await getEventsForProviders(body.providers, { strict: true });

    const conflicts = findDraftConflicts(providerScoped, existingEvents);
    const conflictCount = conflicts.length;

    if (conflictCount > 0 && body.conflictStrategy === "abort") {
      return NextResponse.json(
        {
          error: `Detected ${conflictCount} scheduling conflict(s).`,
          conflicts
        },
        { status: 409 }
      );
    }

    const conflictKeys = new Set(conflicts.map(conflictKey));
    const filteredOccurrences =
      conflictCount > 0 && body.conflictStrategy === "skip"
        ? providerScoped.filter((occurrence) => !conflictKeys.has(occurrenceKey(occurrence)))
        : providerScoped;

    const useExpandedDraftsForCreate = conflictCount > 0 && body.conflictStrategy === "skip";

    const draftsToCreate = useExpandedDraftsForCreate
      ? filteredOccurrences.map((occurrence) => ({
          title: occurrence.title,
          description: occurrence.description,
          location: occurrence.location,
          startISO: occurrence.startISO,
          endISO: occurrence.endISO,
          allDay: occurrence.allDay,
          providerTargets: [occurrence.provider]
        }))
      : plan.drafts;

    if (!draftsToCreate.length) {
      return NextResponse.json({
        created: 0,
        summary: "All proposed occurrences conflicted with existing events. Nothing was created.",
        conflicts
      });
    }

    const events = await createEventsFromDrafts(draftsToCreate, body.providers);

    const skipped = useExpandedDraftsForCreate ? providerScoped.length - draftsToCreate.length : 0;
    const conflictNote =
      skipped > 0 ? ` Skipped ${skipped} conflicting occurrence(s) based on selected strategy.` : "";
    const nativeSeriesNote =
      !useExpandedDraftsForCreate && plan.drafts.some((draft) => draft.recurrence)
        ? " Created provider-native recurring series where supported."
        : "";

    return NextResponse.json({
      created: events.length,
      summary: `Created ${events.length} event(s) across ${body.providers.length} provider(s).${conflictNote}${nativeSeriesNote}`,
      events,
      conflicts
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to confirm plan";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
