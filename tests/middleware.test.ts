import { NextRequest } from "next/server";
import { afterEach, describe, expect, it } from "vitest";
import { middleware } from "@/middleware";

const basic = (pw: string) => `Basic ${Buffer.from(`user:${pw}`).toString("base64")}`;
const original = process.env.APP_ACCESS_TOKEN;
afterEach(() => {
  if (original === undefined) delete process.env.APP_ACCESS_TOKEN;
  else process.env.APP_ACCESS_TOKEN = original;
});

describe("middleware", () => {
  it("is open when no access token is configured but still sets security headers", () => {
    delete process.env.APP_ACCESS_TOKEN;
    const res = middleware(new NextRequest("http://localhost/"));
    expect(res.status).toBe(200);
    expect(res.headers.get("x-frame-options")).toBe("DENY");
    expect(res.headers.get("content-security-policy")).toContain("frame-ancestors 'none'");
  });
  it("requires the token when configured, and exempts /api/health", () => {
    process.env.APP_ACCESS_TOKEN = "correct-horse-battery";
    expect(middleware(new NextRequest("http://localhost/")).status).toBe(401);
    expect(middleware(new NextRequest("http://localhost/api/auth/status", { headers: { authorization: basic("wrong") } })).status).toBe(401);
    expect(middleware(new NextRequest("http://localhost/api/auth/status", { headers: { authorization: basic("correct-horse-battery") } })).status).toBe(200);
    expect(middleware(new NextRequest("http://localhost/api/health")).status).toBe(200);
  });
});
