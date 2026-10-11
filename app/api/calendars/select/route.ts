import { NextResponse } from "next/server";
import { z } from "zod";
import { setSelectedCalendar } from "@/lib/auth/providerStore";

const requestSchema = z.object({
  provider: z.enum(["google", "outlook", "icloud"]),
  calendarId: z.string().min(1),
  calendarName: z.string().optional()
});

export async function POST(request: Request) {
  try {
    const body = requestSchema.parse(await request.json());

    setSelectedCalendar(body.provider, {
      calendarId: body.calendarId,
      calendarName: body.calendarName
    });

    return NextResponse.json({ ok: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to select calendar";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
