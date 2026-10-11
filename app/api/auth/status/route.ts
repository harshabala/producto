import { NextResponse } from "next/server";
import { getProviderConnectionStatus } from "@/lib/auth/providerStore";

export async function GET() {
  return NextResponse.json({
    providers: getProviderConnectionStatus()
  });
}
