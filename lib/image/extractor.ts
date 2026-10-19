import { addDaysToDate, localDate, zonedToUtc } from "@/lib/time/zone";
import type { CalendarProvider, EventDraft } from "@/lib/types";

/** One review draft at 11:00-12:00 tomorrow in the user's timezone, used when no model could read the image. */
export function buildFallbackImagePlan(
  providers: CalendarProvider[],
  timeZone = "UTC",
  now = new Date()
): { summary: string; drafts: EventDraft[] } {
  const tomorrow = addDaysToDate(localDate(now, timeZone), 1);
  const startISO = zonedToUtc(tomorrow, "11:00:00", timeZone).toISOString();
  const endISO = zonedToUtc(tomorrow, "12:00:00", timeZone).toISOString();

  return {
    summary: "Could not confidently extract structured event details from image, created one review draft.",
    drafts: [
      {
        title: "Review imported image details",
        description: "Generated fallback event. Edit before confirming.",
        startISO,
        endISO,
        providerTargets: providers
      }
    ]
  };
}
