import { NextResponse } from "next/server";
import { getProviderConnectionStatus } from "@/lib/auth/providerStore";
import { errorResponse } from "@/lib/security/http";

export async function GET() {
  try {
    return NextResponse.json({ providers: getProviderConnectionStatus() });
  } catch (error) {
    return errorResponse(error, "Failed to read connection status");
  }
}
