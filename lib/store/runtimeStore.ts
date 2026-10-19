import { processSingleton } from "@/lib/store/processSingleton";
import type { CalendarEvent, EventDraft } from "@/lib/types";

export type StoredPlan = {
  id: string;
  summary: string;
  drafts: EventDraft[];
  /** IANA zone the plan was made in; recurrences and all-day dates are interpreted in it. */
  timezone: string;
  createdAt: number;
  /** Set when a confirm request has claimed the plan; prevents replay/double-submit. */
  claimed: boolean;
};

export const PLAN_TTL_MS = 30 * 60 * 1000;
const MAX_PLANS = 200;
const MAX_CACHED_EVENTS = 5000;

const plans = processSingleton("plans", () => new Map<string, StoredPlan>());
const events = processSingleton("createdEvents", () => [] as CalendarEvent[]);

function prunePlans(now = Date.now()): void {
  for (const [id, plan] of plans) {
    if (now - plan.createdAt > PLAN_TTL_MS) plans.delete(id);
  }
  while (plans.size >= MAX_PLANS) {
    const oldest = plans.keys().next().value;
    if (!oldest) break;
    plans.delete(oldest);
  }
}

export function putPlan(summary: string, drafts: EventDraft[], timezone = "UTC"): StoredPlan {
  prunePlans();
  const id = crypto.randomUUID();
  const plan: StoredPlan = { id, summary, drafts, timezone, createdAt: Date.now(), claimed: false };
  plans.set(id, plan);
  return plan;
}

export function getPlan(id: string): StoredPlan | undefined {
  const plan = plans.get(id);
  if (plan && Date.now() - plan.createdAt > PLAN_TTL_MS) {
    plans.delete(id);
    return undefined;
  }
  return plan;
}

/** Atomically claims a plan for execution. Returns null when missing, expired or already claimed. */
export function claimPlan(id: string): StoredPlan | null {
  const plan = getPlan(id);
  if (!plan || plan.claimed) return null;
  plan.claimed = true;
  return plan;
}

/** Releases a claim after a failed or aborted (e.g. conflict) execution so the user can retry. */
export function releasePlan(id: string): void {
  const plan = plans.get(id);
  if (plan) plan.claimed = false;
}

export function deletePlan(id: string): void {
  plans.delete(id);
}

export function appendEvents(newEvents: CalendarEvent[]): void {
  events.push(...newEvents);
  if (events.length > MAX_CACHED_EVENTS) events.splice(0, events.length - MAX_CACHED_EVENTS);
}

export function listEvents(): CalendarEvent[] {
  return [...events].sort((a, b) => a.startISO.localeCompare(b.startISO));
}

export function resetRuntimeStore(): void {
  plans.clear();
  events.length = 0;
}
