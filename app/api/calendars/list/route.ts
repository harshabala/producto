import { NextResponse } from "next/server";
import { z } from "zod";
import { getCalendarsForProvider } from "@/lib/calendar/connectors";

const querySchema = z.object({
  provider: z.enum(["google", "outlook", "icloud"])
});

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const provider = querySchema.parse({ provider: searchParams.get("provider") }).provider;

    const { calendars, selectedCalendarId } = await getCalendarsForProvider(provider);

    return NextResponse.json({
      provider,
      calendars,
      selectedCalendarId
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to list provider calendars";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
