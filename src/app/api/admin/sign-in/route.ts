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

function redirectToSignIn(url: URL, returnPath: string, error: string, retryAfter?: string | null) {
  const signInUrl = new URL("/admin/sign-in", url);
  signInUrl.searchParams.set("next", returnPath);
  signInUrl.searchParams.set("error", error);

  const response = NextResponse.redirect(signInUrl, 303);
  response.headers.set("Cache-Control", "no-store");
  if (retryAfter) response.headers.set("Retry-After", retryAfter);
  return response;
}

export async function POST(request: Request) {
  const url = sameOriginUrl(request);
  if (!url) {
    return reject("Forbidden", 403);
  }

  const returnPath = safeAdminReturnPath(new URL(request.url).searchParams.get("next"));
  const { ADMIN_SECRET, ADMIN_SESSION_SECRET, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY } = process.env;
  if (!ADMIN_SECRET || !ADMIN_SESSION_SECRET || Buffer.byteLength(ADMIN_SESSION_SECRET) < 32
      || !SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
    return redirectToSignIn(url, returnPath, "unavailable");
  }

  const limited = await enforceRateLimit(request, "adminSignIn");
  if (limited) {
    return redirectToSignIn(
      url,
      returnPath,
      limited.status === 429 ? "rate-limited" : "unavailable",
      limited.headers.get("Retry-After"),
    );
  }

  const form = await request.formData().catch(() => null);
  const password = form?.get("password");
  if (typeof password !== "string" || !passwordMatches(password, ADMIN_SECRET)) {
    return redirectToSignIn(url, returnPath, "invalid");
  }

  const response = NextResponse.redirect(new URL(returnPath, url), 303);
  response.headers.set("Cache-Control", "no-store");
  response.cookies.set(sessionCookie, createSession(ADMIN_SESSION_SECRET), {
    ...adminCookieOptions(url),
    maxAge: sessionLifetime,
  });
  return response;
}
