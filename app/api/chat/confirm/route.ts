import { NextResponse } from "next/server";
import { z } from "zod";
import { calendarProviderLabels, createEventsFromDrafts, getEventsForProviders } from "@/lib/calendar/connectors";
import { conflictKey, findDraftConflicts, occurrenceKey, toProviderScopedOccurrences } from "@/lib/scheduling/conflicts";
import { expandRecurringDrafts } from "@/lib/scheduling/recurrence";
import { log, errorInfo } from "@/lib/log";
import { errorResponse, guard, parseBody } from "@/lib/security/http";
import { MAX_JSON_BODY, providerEnum } from "@/lib/security/schemas";
import { claimPlan, deletePlan, getPlan, releasePlan } from "@/lib/store/runtimeStore";

const requestSchema = z.object({
  planId: z.string().uuid(),
  /** Explicit user confirmation is mandatory: nothing is ever created without it. */
  confirmed: z.literal(true),
  providers: z.array(providerEnum).min(1).max(3),
  conflictStrategy: z.enum(["abort", "skip", "force"]).default("abort")
});

export async function POST(request: Request) {
  let claimedId: string | null = null;
  try {
    guard(request, { name: "confirm", limit: 10 });
    const body = await parseBody(request, requestSchema, MAX_JSON_BODY);

    if (!getPlan(body.planId)) {
      return NextResponse.json({ error: "Plan not found or expired" }, { status: 404 });
    }
    // Single-use claim: a replayed or concurrent confirm cannot create duplicate events.
    const plan = claimPlan(body.planId);
    if (!plan) {
      return NextResponse.json({ error: "Plan is already being confirmed or was already used" }, { status: 409 });
    }
    claimedId = plan.id;

    const expandedDrafts = expandRecurringDrafts(plan.drafts, { maxOccurrencesPerDraft: 120, timezone: plan.timezone });
    const providerScoped = toProviderScopedOccurrences(expandedDrafts, body.providers);
    const existingEvents = await getEventsForProviders(body.providers, { strict: true });

    const conflicts = findDraftConflicts(providerScoped, existingEvents, plan.timezone);
    const conflictCount = conflicts.length;

    if (conflictCount > 0 && body.conflictStrategy === "abort") {
      releasePlan(plan.id);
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
      deletePlan(plan.id);
      return NextResponse.json({
        created: 0,
        summary: "All proposed occurrences conflicted with existing events. Nothing was created.",
        conflicts
      });
    }

    const { events, failures } = await createEventsFromDrafts(draftsToCreate, body.providers, { timezone: plan.timezone });
    // Something was created: the plan is consumed even if a provider failed, so a retry cannot duplicate events.
    deletePlan(plan.id);
    claimedId = null;
    log.info("plan confirmed", { planId: plan.id, created: events.length, failed: failures.length, providers: body.providers });

    const skipped = useExpandedDraftsForCreate ? providerScoped.length - draftsToCreate.length : 0;
    const conflictNote =
      skipped > 0 ? ` Skipped ${skipped} conflicting occurrence(s) based on selected strategy.` : "";
    const nativeSeriesNote =
      !useExpandedDraftsForCreate && plan.drafts.some((draft) => draft.recurrence)
        ? " Created provider-native recurring series where supported."
        : "";
    const failureNote = failures.length
      ? ` ${failures.map((failure) => calendarProviderLabels[failure.provider]).join(", ")} failed; events already created were kept. Ask again to schedule the rest there.`
      : "";
    const succeededProviders = body.providers.length - failures.length;

    return NextResponse.json(
      {
        created: events.length,
        summary: `Created ${events.length} event(s) across ${succeededProviders} provider(s).${conflictNote}${nativeSeriesNote}${failureNote}`,
        events,
        conflicts,
        failures
      },
      { status: failures.length ? 207 : 200 }
    );
  } catch (error) {
    // Reaching here means nothing was created (partial results return above), so the plan can be retried.
    if (claimedId) releasePlan(claimedId);
    log.warn("confirm failed", errorInfo(error));
    return errorResponse(error, "Failed to create events. Check the provider connection and try again.");
  }
}
