import { NextResponse } from "next/server";
import { z } from "zod";
import { log, errorInfo } from "@/lib/log";
import { runLLM } from "@/lib/llm/router";
import { buildHeuristicPlan, buildPlanningMessages, parseModelPlan } from "@/lib/scheduling/planner";
import { errorResponse, guard, parseBody } from "@/lib/security/http";
import { contextEventSchema, llmConfigSchema, MAX_JSON_BODY, MAX_PROMPT_CHARS, providerEnum, timezoneSchema } from "@/lib/security/schemas";
import { putPlan } from "@/lib/store/runtimeStore";
import type { CalendarProvider, EventDraft, PlanResponse } from "@/lib/types";

const requestSchema = z.object({
  prompt: z.string().min(1).max(MAX_PROMPT_CHARS),
  timezone: timezoneSchema,
  providers: z.array(providerEnum).min(1).max(3),
  existingEvents: z.array(contextEventSchema).max(100).optional(),
  llm: llmConfigSchema
});

/**
 * Planning only. This route NEVER writes to a calendar: it stores a proposed plan and returns it for
 * human review. Event creation happens exclusively in /api/chat/confirm after an explicit confirmation.
 */
export async function POST(request: Request) {
  try {
    guard(request, { name: "plan", limit: 20 });
    const body = await parseBody(request, requestSchema, MAX_JSON_BODY);
    const providers = body.providers as CalendarProvider[];

    const messages = buildPlanningMessages({
      prompt: body.prompt,
      timezone: body.timezone,
      providers,
      existingEvents: body.existingEvents ?? []
    });

    let summary: string;
    let drafts: EventDraft[];
    let providerUsed: PlanResponse["provider"] = body.llm.provider;
    let fallbackUsed = false;

    try {
      const llmResult = await runLLM(messages, body.llm);
      const parsed = parseModelPlan(llmResult.text, providers, body.timezone);
      summary = parsed.summary;
      drafts = parsed.drafts;
      providerUsed = llmResult.providerUsed;
      fallbackUsed = llmResult.fallbackUsed;
    } catch (error) {
      log.warn("llm plan failed; using heuristic", { provider: body.llm.provider, ...errorInfo(error) });
      const heuristic = buildHeuristicPlan(body.prompt, providers, body.timezone);
      summary = `${heuristic.summary} (Used local heuristic parser.)`;
      drafts = heuristic.drafts;
      providerUsed = "heuristic";
      fallbackUsed = true;
    }

    const plan = putPlan(summary, drafts, body.timezone);
    log.info("plan created", { planId: plan.id, drafts: drafts.length, provider: providerUsed, fallbackUsed });

    return NextResponse.json({ planId: plan.id, summary, drafts, provider: providerUsed, fallbackUsed });
  } catch (error) {
    return errorResponse(error, "Failed to create plan");
  }
}
