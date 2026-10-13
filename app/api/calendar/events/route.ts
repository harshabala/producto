import { NextResponse } from "next/server";
import { z } from "zod";
import { getEventsForProviders } from "@/lib/calendar/connectors";
import { errorResponse, guard } from "@/lib/security/http";
import { providerEnum } from "@/lib/security/schemas";

const querySchema = z.array(providerEnum).min(1).max(3);

export async function GET(request: Request) {
  try {
    guard(request, { name: "events", limit: 60 });
    const { searchParams } = new URL(request.url);
    const raw = searchParams.get("providers");
    const providers = querySchema.parse(raw ? raw.split(",").filter(Boolean) : ["google", "outlook", "icloud"]);
    const events = await getEventsForProviders(providers);
    return NextResponse.json({ events });
  } catch (error) {
    return errorResponse(error, "Failed to load events");
  }
}
