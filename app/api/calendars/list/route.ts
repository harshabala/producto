import { NextResponse } from "next/server";
import { z } from "zod";
import { getCalendarsForProvider } from "@/lib/calendar/connectors";
import { errorResponse, guard } from "@/lib/security/http";
import { providerEnum } from "@/lib/security/schemas";

const querySchema = z.object({ provider: providerEnum });

export async function GET(request: Request) {
  try {
    guard(request, { name: "calendars-list", limit: 60 });
    const { searchParams } = new URL(request.url);
    const provider = querySchema.parse({ provider: searchParams.get("provider") }).provider;
    const { calendars, selectedCalendarId } = await getCalendarsForProvider(provider);
    return NextResponse.json({ provider, calendars, selectedCalendarId });
  } catch (error) {
    return errorResponse(error, "Failed to list provider calendars");
  }
}
