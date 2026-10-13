import { NextResponse } from "next/server";
import { z } from "zod";
import { revokeGoogleToken } from "@/lib/auth/googleAuth";
import { clearICloudCredentials, clearOAuthTokens, clearProviderError, clearSelectedCalendar } from "@/lib/auth/providerStore";
import { log } from "@/lib/log";
import { errorResponse, guard, parseBody } from "@/lib/security/http";
import { MAX_JSON_BODY, providerEnum } from "@/lib/security/schemas";

const schema = z.object({ provider: providerEnum });

export async function POST(request: Request) {
  try {
    guard(request, { name: "disconnect", limit: 20 });
    const body = await parseBody(request, schema, MAX_JSON_BODY);

    let revoked: boolean | null = null;
    if (body.provider === "icloud") {
      clearICloudCredentials();
    } else {
      // Revoke upstream first (best effort), then always remove local tokens.
      // Microsoft exposes no token revocation endpoint for this flow: access is removed at https://account.microsoft.com/privacy/app-access.
      if (body.provider === "google") revoked = await revokeGoogleToken();
      clearOAuthTokens(body.provider);
    }
    clearSelectedCalendar(body.provider);
    clearProviderError(body.provider);
    log.info("provider disconnected", { provider: body.provider, upstreamRevoked: revoked });

    return NextResponse.json({ ok: true, upstreamRevoked: revoked });
  } catch (error) {
    return errorResponse(error, "Failed to disconnect provider");
  }
}
