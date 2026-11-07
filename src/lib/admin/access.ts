import type { NextRequest } from "next/server";
import { sessionCookie, verifySession } from "./session";

export function hasAdminSession(token: string | undefined): boolean {
  return verifySession(token, process.env.ADMIN_SESSION_SECRET);
}

export function sameOriginUrl(request: Request): URL | null {
  const configured = process.env.APP_ORIGIN?.trim();
  const expected = URL.parse(configured || request.url);
  if (!expected || (configured && (
    !["http:", "https:"].includes(expected.protocol)
    || expected.username || expected.password || expected.pathname !== "/" || expected.search || expected.hash
  ))) return null;
  return request.headers.get("origin") === expected.origin ? expected : null;
}

export function requireAdmin(request: NextRequest): Response | undefined {
  const headers = { "Cache-Control": "no-store" };
  if (!["GET", "HEAD"].includes(request.method) && !sameOriginUrl(request)) {
    return new Response("Forbidden", { status: 403, headers });
  }
  if (!hasAdminSession(request.cookies.get(sessionCookie)?.value)) {
    return new Response("Unauthorized", { status: 401, headers });
  }
}

export function adminCookieOptions(url: URL) {
  return {
    httpOnly: true,
    secure: url.protocol === "https:",
    sameSite: "strict",
    path: "/",
  } as const;
}
