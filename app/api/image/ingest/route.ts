import { NextResponse } from "next/server";
import { z } from "zod";
import { buildFallbackImagePlan } from "@/lib/image/extractor";
import { runVision } from "@/lib/llm/router";
import { log, errorInfo } from "@/lib/log";
import { buildImageExtractionPrompt, parseModelPlan } from "@/lib/scheduling/planner";
import { errorResponse, guard, parseBody } from "@/lib/security/http";
import { llmConfigSchema, MAX_IMAGE_BODY, providerEnum, timezoneSchema } from "@/lib/security/schemas";
import { putPlan } from "@/lib/store/runtimeStore";
import type { CalendarProvider, EventDraft, PlanResponse } from "@/lib/types";

const requestSchema = z.object({
  imageBase64: z
    .string()
    .min(20)
    .max(MAX_IMAGE_BODY)
    .regex(/^[A-Za-z0-9+/=\r\n]+$/, "Image must be base64 encoded"),
  timezone: timezoneSchema,
  providers: z.array(providerEnum).min(1).max(3),
  llm: llmConfigSchema
});

/** Extraction only; creating events requires a separate explicit confirmation. */
export async function POST(request: Request) {
  try {
    guard(request, { name: "ingest", limit: 10 });
    const body = await parseBody(request, requestSchema, MAX_IMAGE_BODY + 16 * 1024);
    const providers = body.providers as CalendarProvider[];
    const prompt = buildImageExtractionPrompt(body.timezone, providers);

    let summary: string;
    let drafts: EventDraft[];
    let providerUsed: PlanResponse["provider"] = body.llm.provider;
    let fallbackUsed = false;

    try {
      const vision = await runVision(prompt, body.imageBase64, body.llm);
      const parsed = parseModelPlan(vision.text, providers, body.timezone);
      summary = parsed.summary;
      drafts = parsed.drafts;
      providerUsed = vision.providerUsed;
      fallbackUsed = vision.fallbackUsed;
    } catch (error) {
      log.warn("vision extraction failed; using fallback", { provider: body.llm.provider, ...errorInfo(error) });
      const fallback = buildFallbackImagePlan(providers, body.timezone);
      summary = fallback.summary;
      drafts = fallback.drafts;
      providerUsed = "heuristic";
      fallbackUsed = true;
    }

    const plan = putPlan(summary, drafts, body.timezone);
    return NextResponse.json({ planId: plan.id, summary, drafts, provider: providerUsed, fallbackUsed });
  } catch (error) {
    return errorResponse(error, "Failed to ingest image");
  }
}
