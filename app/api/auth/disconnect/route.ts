import { NextResponse } from "next/server";
import { z } from "zod";
import { clearICloudCredentials, clearOAuthTokens, clearProviderError, clearSelectedCalendar } from "@/lib/auth/providerStore";

const schema = z.object({
  provider: z.enum(["google", "outlook", "icloud"])
});

export async function POST(request: Request) {
  try {
    const body = schema.parse(await request.json());

    if (body.provider === "icloud") {
      clearICloudCredentials();
    } else {
      clearOAuthTokens(body.provider);
    }
    clearSelectedCalendar(body.provider);
    clearProviderError(body.provider);

    return NextResponse.json({ ok: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to disconnect provider";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
