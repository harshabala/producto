import { NextResponse } from "next/server";
import { getEventsForProviders } from "@/lib/calendar/connectors";
import type { CalendarProvider } from "@/lib/types";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const providerParam = searchParams.get("providers");

  const providers = (providerParam?.split(",") ?? ["google", "outlook", "icloud"]).filter(Boolean) as CalendarProvider[];
  const events = await getEventsForProviders(providers);

  return NextResponse.json({ events });
}
