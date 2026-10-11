import { NextResponse } from "next/server";
import { z } from "zod";
import { runVision } from "@/lib/llm/router";
import { buildFallbackImagePlan } from "@/lib/image/extractor";
import { buildImageExtractionPrompt, parseModelPlan } from "@/lib/scheduling/planner";
import { putPlan } from "@/lib/store/runtimeStore";
import type { CalendarProvider, EventDraft } from "@/lib/types";

const requestSchema = z.object({
  imageBase64: z.string().min(20),
  timezone: z.string().min(1),
  providers: z.array(z.enum(["google", "outlook", "icloud"])).min(1),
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

    const prompt = buildImageExtractionPrompt(body.timezone, body.providers as CalendarProvider[]);

    let summary: string;
    let drafts: EventDraft[];
    let providerUsed = body.llm.provider;
    let fallbackUsed = false;

    try {
      const vision = await runVision(prompt, body.imageBase64, body.llm);
      const parsed = parseModelPlan(vision.text, body.providers as CalendarProvider[]);
      summary = parsed.summary;
      drafts = parsed.drafts;
      providerUsed = vision.providerUsed;
      fallbackUsed = vision.fallbackUsed;
    } catch {
      const fallback = buildFallbackImagePlan(body.providers as CalendarProvider[]);
      summary = fallback.summary;
      drafts = fallback.drafts;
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
    const message = error instanceof Error ? error.message : "Failed to ingest image";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
