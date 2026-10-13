import { NextResponse } from "next/server";
import { z } from "zod";
import { setICloudCredentials, setProviderError, setSelectedCalendar } from "@/lib/auth/providerStore";
import { verifyICloudCredentials } from "@/lib/calendar/providers/icloud";
import { log, errorInfo } from "@/lib/log";
import { errorResponse, guard, parseBody } from "@/lib/security/http";
import { assertSafeOutboundUrl, icloudUrlPolicy } from "@/lib/security/netGuard";
import { MAX_JSON_BODY } from "@/lib/security/schemas";

const schema = z.object({
  appleId: z.string().email().max(254),
  appPassword: z.string().min(8).max(64),
  calendarUrl: z.string().url().max(512)
});

export async function POST(request: Request) {
  try {
    // Credential endpoint: tight rate limit against guessing and abuse.
    guard(request, { name: "icloud-connect", limit: 10 });
    const body = await parseBody(request, schema, MAX_JSON_BODY);

    // SSRF / credential-exfiltration guard: Basic credentials are only ever sent to iCloud CalDAV hosts.
    await assertSafeOutboundUrl(body.calendarUrl, icloudUrlPolicy());

    const credentials = { appleId: body.appleId, appPassword: body.appPassword, calendarUrl: body.calendarUrl };

    await verifyICloudCredentials(credentials);
    setICloudCredentials(credentials);
    setSelectedCalendar("icloud", { calendarId: credentials.calendarUrl, calendarName: "iCloud Calendar" });
    log.info("icloud connected");

    return NextResponse.json({ ok: true });
  } catch (error) {
    log.warn("icloud connect failed", errorInfo(error));
    setProviderError("icloud", "Connection failed");
    return errorResponse(error, "Failed to connect iCloud Calendar. Check the Apple ID, app-specific password and calendar URL.");
  }
}
