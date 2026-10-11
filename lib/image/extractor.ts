import type { CalendarProvider, EventDraft } from "@/lib/types";

function tomorrowAt(hour: number): string {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + 1);
  date.setUTCHours(hour, 0, 0, 0);
  return date.toISOString();
}

export function buildFallbackImagePlan(providers: CalendarProvider[]): { summary: string; drafts: EventDraft[] } {
  const startISO = tomorrowAt(11);
  const endISO = tomorrowAt(12);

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
