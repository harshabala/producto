import { NextResponse } from "next/server";
import { z } from "zod";
import { setICloudCredentials, setProviderError, setSelectedCalendar } from "@/lib/auth/providerStore";
import { verifyICloudCredentials } from "@/lib/calendar/providers/icloud";

const schema = z.object({
  appleId: z.string().email(),
  appPassword: z.string().min(8),
  calendarUrl: z.string().url().refine((value) => value.startsWith("https://"), {
    message: "calendarUrl must be an https URL"
  })
});

export async function POST(request: Request) {
  try {
    const body = schema.parse(await request.json());

    const credentials = {
      appleId: body.appleId,
      appPassword: body.appPassword,
      calendarUrl: body.calendarUrl
    };

    await verifyICloudCredentials(credentials);
    setICloudCredentials(credentials);
    setSelectedCalendar("icloud", {
      calendarId: credentials.calendarUrl,
      calendarName: "iCloud Calendar"
    });

    return NextResponse.json({ ok: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to connect iCloud Calendar";
    setProviderError("icloud", message);
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
