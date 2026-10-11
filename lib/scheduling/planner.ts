import { z } from "zod";
import type { CalendarEvent, CalendarProvider, ChatMessage, EventDraft, RecurrenceRule, Weekday } from "@/lib/types";

const providersSchema = z.enum(["google", "outlook", "icloud"]);
const weekdaySchema = z.enum(["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"]);

const recurrenceSchema = z.object({
  frequency: z.enum(["daily", "weekly"]),
  interval: z.number().int().min(1).max(60).optional(),
  count: z.number().int().min(1).max(200).optional(),
  untilISO: z.string().optional(),
  byWeekday: z.array(weekdaySchema).optional()
});

const planSchema = z.object({
  summary: z.string().min(1),
  drafts: z
    .array(
      z.object({
        title: z.string().min(1),
        description: z.string().optional().nullable(),
        location: z.string().optional().nullable(),
        startISO: z.string().min(1),
        endISO: z.string().min(1),
        allDay: z.boolean().optional(),
        recurrence: recurrenceSchema.optional(),
        providerTargets: z.array(providersSchema).optional()
      })
    )
    .min(1)
});

function recurrenceShapeExample(providers: CalendarProvider[]): string {
  return [
    "{",
    '  "summary": "short summary",',
    '  "drafts": [',
    "    {",
    '      "title": "Event title",',
    '      "description": "optional",',
    '      "location": "optional",',
    '      "startISO": "ISO-8601 datetime",',
    '      "endISO": "ISO-8601 datetime",',
    '      "allDay": false,',
    '      "recurrence": {',
    '        "frequency": "daily",',
    '        "interval": 1,',
    '        "count": 6,',
    '        "untilISO": "optional ISO-8601",',
    '        "byWeekday": ["monday", "wednesday", "friday"]',
    "      },",
    `      "providerTargets": ${JSON.stringify(providers)}`,
    "    }",
    "  ]",
    "}"
  ].join("\n");
}

export function buildPlanningMessages(input: {
  prompt: string;
  timezone: string;
  providers: CalendarProvider[];
  existingEvents: CalendarEvent[];
}): ChatMessage[] {
  const system = [
    "You are a calendar planning assistant.",
    `Timezone: ${input.timezone}`,
    `Target calendar providers: ${input.providers.join(", ") || "google"}.`,
    "Return strict JSON with shape:",
    recurrenceShapeExample(input.providers),
    "Use recurrence for repeated schedules instead of duplicating identical drafts.",
    "If recurrence is not needed, omit recurrence.",
    "Do not include markdown or explanation outside JSON."
  ].join("\n");

  const currentEvents = input.existingEvents.length ? JSON.stringify(input.existingEvents.slice(0, 40)) : "[]";

  return [
    { role: "system", content: system },
    {
      role: "user",
      content: `Existing events sample: ${currentEvents}\n\nUser request: ${input.prompt}`
    }
  ];
}

function parseLooseJSON(raw: string): unknown {
  const fencedMatch = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = (fencedMatch?.[1] ?? raw).trim();

  return JSON.parse(candidate);
}

function normalizeWeekdays(byWeekday: Weekday[] | undefined): Weekday[] | undefined {
  if (!byWeekday?.length) {
    return undefined;
  }
  return Array.from(new Set(byWeekday));
}

function normalizeRecurrence(recurrence: z.infer<typeof recurrenceSchema> | undefined): RecurrenceRule | undefined {
  if (!recurrence) {
    return undefined;
  }

  const untilDate = recurrence.untilISO ? new Date(recurrence.untilISO) : null;
  const normalizedUntilISO =
    untilDate && Number.isFinite(untilDate.valueOf()) ? untilDate.toISOString() : undefined;

  const normalized: RecurrenceRule = {
    frequency: recurrence.frequency,
    interval: recurrence.interval,
    count: recurrence.count,
    untilISO: normalizedUntilISO,
    byWeekday: normalizeWeekdays(recurrence.byWeekday)
  };

  if (!normalized.interval) {
    delete normalized.interval;
  }

  if (!normalized.count) {
    delete normalized.count;
  }

  if (!normalized.untilISO || !Number.isFinite(new Date(normalized.untilISO).valueOf())) {
    delete normalized.untilISO;
  }

  if (!normalized.byWeekday?.length) {
    delete normalized.byWeekday;
  }

  return normalized;
}

function normalizeDrafts(drafts: Array<z.infer<typeof planSchema>["drafts"][number]>, providers: CalendarProvider[]): EventDraft[] {
  return drafts
    .map((draft) => ({
      title: draft.title,
      description: draft.description ?? undefined,
      location: draft.location ?? undefined,
      startISO: new Date(draft.startISO).toISOString(),
      endISO: new Date(draft.endISO).toISOString(),
      allDay: draft.allDay ?? false,
      recurrence: normalizeRecurrence(draft.recurrence),
      providerTargets: draft.providerTargets?.length ? draft.providerTargets : providers
    }))
    .filter((draft) => {
      const start = new Date(draft.startISO).valueOf();
      const end = new Date(draft.endISO).valueOf();
      return Number.isFinite(start) && Number.isFinite(end) && end > start;
    });
}

export function parseModelPlan(raw: string, providers: CalendarProvider[]): { summary: string; drafts: EventDraft[] } {
  const payload = parseLooseJSON(raw);
  const parsed = planSchema.parse(payload);

  const drafts = normalizeDrafts(parsed.drafts, providers);

  if (!drafts.length) {
    throw new Error("No valid event drafts were produced");
  }

  return {
    summary: parsed.summary,
    drafts
  };
}

function midnight(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

function addDays(base: Date, days: number): Date {
  const next = new Date(base);
  next.setUTCDate(next.getUTCDate() + days);
  return next;
}

function setHour(base: Date, hour: number): Date {
  const next = new Date(base);
  next.setUTCHours(hour, 0, 0, 0);
  return next;
}

function extractActivity(prompt: string): string {
  const match = prompt.match(/(?:for|to)\s+([a-z][a-z0-9\s-]{2,})/i);
  return match?.[1]?.trim() ?? "Focused block";
}

export function buildHeuristicPlan(prompt: string, providers: CalendarProvider[]): { summary: string; drafts: EventDraft[] } {
  const lower = prompt.toLowerCase();
  const dayMatch = lower.match(/next\s+(\d+)\s+days?/);
  const explicitDayCount = dayMatch ? Math.max(1, Math.min(60, Number(dayMatch[1]))) : undefined;

  const startDay = midnight(new Date());
  const firstOccurrence = addDays(startDay, 1);
  const startISO = setHour(firstOccurrence, 18).toISOString();
  const endISO = setHour(firstOccurrence, 19).toISOString();

  const activity = extractActivity(prompt);
  const draft: EventDraft = {
    title: activity,
    startISO,
    endISO,
    description: "Created from heuristic parser",
    providerTargets: providers
  };

  if (/every\s+weekday/.test(lower)) {
    draft.recurrence = {
      frequency: "weekly",
      interval: 1,
      byWeekday: ["monday", "tuesday", "wednesday", "thursday", "friday"],
      count: explicitDayCount ?? 20
    };
  } else if (/every\s+day/.test(lower) || (explicitDayCount && explicitDayCount > 1)) {
    draft.recurrence = {
      frequency: "daily",
      interval: 1,
      count: explicitDayCount ?? 7
    };
  }

  const summary = draft.recurrence
    ? `Prepared recurring schedule for ${activity}.`
    : `Prepared 1 event for ${activity}.`;

  return {
    summary,
    drafts: [draft]
  };
}

export function buildImageExtractionPrompt(timezone: string, providers: CalendarProvider[]): string {
  return [
    "Extract calendar-ready events from this image.",
    `Timezone: ${timezone}`,
    "Return strict JSON with this shape:",
    recurrenceShapeExample(providers),
    "Use recurrence if the image implies a repeating schedule.",
    "If date or time is missing, infer a reasonable default and mention it in summary.",
    "No markdown, no additional text."
  ].join("\n");
}
