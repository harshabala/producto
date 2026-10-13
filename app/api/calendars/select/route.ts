import { NextResponse } from "next/server";
import { z } from "zod";
import { getICloudCredentials, setSelectedCalendar } from "@/lib/auth/providerStore";
import { errorResponse, guard, parseBody } from "@/lib/security/http";
import { assertSafeOutboundUrl, icloudUrlPolicy } from "@/lib/security/netGuard";
import { MAX_JSON_BODY, providerEnum } from "@/lib/security/schemas";

const requestSchema = z.object({
  provider: providerEnum,
  calendarId: z.string().min(1).max(512),
  calendarName: z.string().max(200).optional()
});

export async function POST(request: Request) {
  try {
    guard(request, { name: "calendars-select", limit: 30 });
    const body = await parseBody(request, requestSchema, MAX_JSON_BODY);

    if (body.provider === "icloud") {
      // The iCloud calendar id is used as a request URL: it must be an allowed iCloud host.
      if (!getICloudCredentials()) throw new Error("iCloud Calendar is not connected");
      await assertSafeOutboundUrl(body.calendarId, icloudUrlPolicy());
    }

    setSelectedCalendar(body.provider, { calendarId: body.calendarId, calendarName: body.calendarName });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return errorResponse(error, "Failed to select calendar");
  }
}
