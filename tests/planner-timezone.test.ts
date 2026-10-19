import { describe, expect, it } from "vitest";
import { buildFallbackImagePlan } from "@/lib/image/extractor";
import { buildHeuristicPlan, buildImageExtractionPrompt, buildPlanningMessages, parseModelPlan } from "@/lib/scheduling/planner";

const plan = (draft: object) => JSON.stringify({ summary: "s", drafts: [draft] });
const NOW = new Date("2026-10-20T01:30:00.000Z"); // Monday 2026-10-19 18:30 in Los Angeles

describe("planner prompts tell the model what 'now' is", () => {
  it("includes the user's local date, weekday and offset", () => {
    const messages = buildPlanningMessages({
      prompt: "gym tomorrow at 7am",
      timezone: "America/Los_Angeles",
      providers: ["google"],
      existingEvents: [],
      now: NOW
    });
    expect(messages[0].content).toContain("Monday 2026-10-19");
    expect(messages[0].content).toContain("UTC-07:00");
    expect(messages[0].content).toMatch(/offset/i);
  });

  it("does the same for image extraction", () => {
    const prompt = buildImageExtractionPrompt("Asia/Kolkata", ["google"], NOW);
    expect(prompt).toContain("2026-10-20");
    expect(prompt).toContain("UTC+05:30");
  });
});

describe("parseModelPlan in the user's timezone", () => {
  it("reads offset-less times as the user's wall clock, not the server's", () => {
    const out = parseModelPlan(plan({ title: "Gym", startISO: "2026-10-21T07:00:00", endISO: "2026-10-21T08:00:00" }), ["google"], "America/Los_Angeles");
    expect(out.drafts[0].startISO).toBe("2026-10-21T14:00:00.000Z");
    expect(out.drafts[0].endISO).toBe("2026-10-21T15:00:00.000Z");
  });

  it("keeps explicit offsets", () => {
    const out = parseModelPlan(plan({ title: "Call", startISO: "2026-10-21T07:00:00+05:30", endISO: "2026-10-21T08:00:00+05:30" }), ["google"], "UTC");
    expect(out.drafts[0].startISO).toBe("2026-10-21T01:30:00.000Z");
  });

  it("normalises all-day drafts to local dates with an exclusive end", () => {
    // Local midnight in Kolkata is the previous day in UTC; the date must not shift.
    const a = parseModelPlan(plan({ title: "Holiday", allDay: true, startISO: "2026-10-21T00:00:00+05:30", endISO: "2026-10-21T23:59:00+05:30" }), ["google"], "Asia/Kolkata");
    expect(a.drafts[0].startISO).toBe("2026-10-21T00:00:00.000Z");
    expect(a.drafts[0].endISO).toBe("2026-10-22T00:00:00.000Z");
    const b = parseModelPlan(plan({ title: "Trip", allDay: true, startISO: "2026-10-21", endISO: "2026-10-21" }), ["google"], "America/Los_Angeles");
    expect(b.drafts[0].startISO).toBe("2026-10-21T00:00:00.000Z");
    expect(b.drafts[0].endISO).toBe("2026-10-22T00:00:00.000Z");
  });

  it("treats a date-only recurrence end as inclusive of that local day", () => {
    const out = parseModelPlan(
      plan({ title: "Run", startISO: "2026-10-21T07:00:00", endISO: "2026-10-21T08:00:00", recurrence: { frequency: "daily", untilISO: "2026-10-25" } }),
      ["google"],
      "America/Los_Angeles"
    );
    expect(new Date(out.drafts[0].recurrence!.untilISO!).valueOf()).toBeGreaterThan(Date.parse("2026-10-25T14:00:00Z"));
  });

  it("extracts the JSON object when a model wraps it in prose", () => {
    const raw = `Sure! Here is your plan:\n${plan({ title: "Lunch", startISO: "2026-10-21T12:00:00Z", endISO: "2026-10-21T13:00:00Z" })}\nLet me know.`;
    expect(parseModelPlan(raw, ["google"]).drafts[0].title).toBe("Lunch");
  });
});

describe("fallback plans use the user's local time", () => {
  it("heuristic plan schedules 18:00 local tomorrow", () => {
    const { drafts } = buildHeuristicPlan("badminton", ["google"], "America/Los_Angeles", NOW);
    expect(drafts[0].startISO).toBe("2026-10-21T01:00:00.000Z"); // 2026-10-20 18:00 PDT
  });

  it("heuristic plan understands a time range and the activity", () => {
    const { drafts } = buildHeuristicPlan("For the next 6 days, block 6:30-7:30 PM for badminton.", ["google"], "Asia/Kolkata", NOW);
    expect(drafts[0].title.toLowerCase()).toBe("badminton");
    expect(drafts[0].startISO).toBe("2026-10-21T13:00:00.000Z"); // 18:30 IST
    expect(drafts[0].endISO).toBe("2026-10-21T14:00:00.000Z");
    expect(drafts[0].recurrence).toMatchObject({ frequency: "daily", count: 6 });
  });

  it("heuristic plan titles requests that have no 'for X' phrase", () => {
    const { drafts } = buildHeuristicPlan("gym every day for the next 3 days 7-8am", ["google"], "UTC", NOW);
    expect(drafts[0].title).toBe("Gym");
    expect(drafts[0].startISO.slice(11, 16)).toBe("07:00");
    expect(drafts[0].recurrence).toMatchObject({ frequency: "daily", count: 3 });
  });

  it("image fallback is 11:00 local tomorrow", () => {
    const { drafts } = buildFallbackImagePlan(["google"], "America/New_York", NOW);
    expect(drafts[0].startISO).toBe("2026-10-20T15:00:00.000Z");
  });
});
