import { NextResponse } from "next/server";
import { z } from "zod";
import { runLLM } from "@/lib/llm/router";
import { buildHeuristicPlan, buildPlanningMessages, parseModelPlan } from "@/lib/scheduling/planner";
import { putPlan } from "@/lib/store/runtimeStore";
import type { CalendarProvider, EventDraft } from "@/lib/types";

const requestSchema = z.object({
  prompt: z.string().min(1),
  timezone: z.string().min(1),
  providers: z.array(z.enum(["google", "outlook", "icloud"])).min(1),
  existingEvents: z.array(z.any()).optional(),
  llm: z.object({
    provider: z.enum(["openai", "gemini", "openai_compatible", "ollama"]),
    apiKey: z.string().optional(),
    model: z.string().optional(),
    baseUrl: z.string().optional(),
    ollamaBaseUrl: z.string().optional(),
    ollamaModel: z.string().optional(),
    enableOllamaFallback: z.boolean()
  })
});

export async function POST(request: Request) {
  try {
    const body = requestSchema.parse(await request.json());

    const messages = buildPlanningMessages({
      prompt: body.prompt,
      timezone: body.timezone,
      providers: body.providers as CalendarProvider[],
      existingEvents: body.existingEvents ?? []
    });

    let summary: string;
    let drafts: EventDraft[];
    let providerUsed = body.llm.provider;
    let fallbackUsed = false;

    try {
      const llmResult = await runLLM(messages, body.llm);
      const parsed = parseModelPlan(llmResult.text, body.providers as CalendarProvider[]);
      summary = parsed.summary;
      drafts = parsed.drafts;
      providerUsed = llmResult.providerUsed;
      fallbackUsed = llmResult.fallbackUsed;
    } catch {
      const heuristic = buildHeuristicPlan(body.prompt, body.providers as CalendarProvider[]);
      summary = `${heuristic.summary} (Used local heuristic parser.)`;
      drafts = heuristic.drafts;
      providerUsed = "ollama";
      fallbackUsed = true;
    }

    const plan = putPlan(summary, drafts);

    return NextResponse.json({
      planId: plan.id,
      summary,
      drafts,
      provider: providerUsed,
      fallbackUsed
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to create plan";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
