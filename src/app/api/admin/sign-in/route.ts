import { NextResponse } from "next/server";
import { adminCookieOptions, sameOriginUrl } from "../../../../lib/admin/access";
import { enforceRateLimit } from "../../../../lib/security/rate-limit";
import { safeAdminReturnPath } from "../../../../lib/admin/return-path";
import {
  createSession, passwordMatches, sessionCookie, sessionLifetime,
} from "../../../../lib/admin/session";

function reject(message: string, status: number) {
  return new Response(message, { status, headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  const url = sameOriginUrl(request);
  if (!url) {
    return reject("Forbidden", 403);
  }

  const { ADMIN_SECRET, ADMIN_SESSION_SECRET, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY } = process.env;
  if (!ADMIN_SECRET || !ADMIN_SESSION_SECRET || Buffer.byteLength(ADMIN_SESSION_SECRET) < 32
      || !SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
    return reject("Sign-in is unavailable", 503);
  }

  const limited = await enforceRateLimit(request, "adminSignIn");
  if (limited) return limited;

  const form = await request.formData().catch(() => null);
  const password = form?.get("password");
  if (typeof password !== "string" || !passwordMatches(password, ADMIN_SECRET)) {
    return reject("Invalid credentials", 401);
  }

  const returnPath = safeAdminReturnPath(form?.get("next"));
  const response = NextResponse.redirect(new URL(returnPath, url), 303);
  response.headers.set("Cache-Control", "no-store");
  response.cookies.set(sessionCookie, createSession(ADMIN_SESSION_SECRET), {
    ...adminCookieOptions(url),
    maxAge: sessionLifetime,
  });
  return response;
}
