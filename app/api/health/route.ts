import { NextResponse } from "next/server";
import { validateEnv } from "@/lib/env";

export const dynamic = "force-dynamic";

/** Liveness + configuration readiness. Contains no secrets, tokens or user data. */
export async function GET() {
  const report = validateEnv();
  const body = {
    status: report.ok ? "ok" : "degraded",
    version: process.env.npm_package_version ?? "unknown",
    uptimeSeconds: Math.round(process.uptime()),
    config: { ok: report.ok, errorCount: report.errors.length, warningCount: report.warnings.length }
  };
  return NextResponse.json(body, { status: report.ok ? 200 : 503 });
}
