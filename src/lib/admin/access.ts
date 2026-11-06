import type { NextRequest } from "next/server";
import { sessionCookie, verifySession } from "./session";

export function hasAdminSession(token: string | undefined): boolean {
  return verifySession(token, process.env.ADMIN_SESSION_SECRET);
}

export function isSameOrigin(request: Request): boolean {
  return request.headers.get("origin") === new URL(request.url).origin;
}

export function requireAdmin(request: NextRequest): Response | undefined {
  const headers = { "Cache-Control": "no-store" };
  if (!["GET", "HEAD"].includes(request.method) && !isSameOrigin(request)) {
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
