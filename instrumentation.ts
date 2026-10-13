export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (process.env.SKIP_ENV_VALIDATION === "true" || process.env.NEXT_PHASE === "phase-production-build") return;
  const { validateEnv } = await import("@/lib/env");
  const { log } = await import("@/lib/log");
  const report = validateEnv();
  for (const warning of report.warnings) log.warn("config warning", { detail: warning });
  if (!report.ok) {
    for (const error of report.errors) log.error("config error", { detail: error });
    throw new Error(`Invalid configuration: ${report.errors.length} error(s). See logs.`);
  }
  log.info("producto started", { env: process.env.NODE_ENV });
}
