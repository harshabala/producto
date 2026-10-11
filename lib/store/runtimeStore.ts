import type { CalendarEvent, EventDraft } from "@/lib/types";

type StoredPlan = {
  id: string;
  summary: string;
  drafts: EventDraft[];
  createdAt: number;
};

const plans = new Map<string, StoredPlan>();
const events: CalendarEvent[] = [];

export function putPlan(summary: string, drafts: EventDraft[]): StoredPlan {
  const id = crypto.randomUUID();
  const plan = { id, summary, drafts, createdAt: Date.now() };
  plans.set(id, plan);
  return plan;
}

export function getPlan(id: string): StoredPlan | undefined {
  return plans.get(id);
}

export function appendEvents(newEvents: CalendarEvent[]): void {
  events.push(...newEvents);
}

export function listEvents(): CalendarEvent[] {
  return [...events].sort((a, b) => a.startISO.localeCompare(b.startISO));
}
