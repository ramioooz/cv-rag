import { NextResponse } from "next/server";
import { adminCookieOptions, sameOriginUrl } from "../../../../lib/admin/access";
import { enforceRateLimit } from "../../../../lib/security/rate-limit";
import { BodyTooLargeError, readLimitedBody } from "../../../../lib/http/body";
import { safeAdminReturnPath } from "../../../../lib/admin/return-path";
import {
  createSession, passwordMatches, sessionCookie, sessionLifetime,
} from "../../../../lib/admin/session";

const maxSignInBodyBytes = 1024;
const maxPasswordCharacters = 64;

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

  let password: string | null = null;
  try {
    const contentType = request.headers.get("content-type")?.split(";", 1)[0].trim().toLowerCase();
    if (contentType !== "application/x-www-form-urlencoded") {
      return reject("Invalid sign-in request", 400);
    }
    const body = await readLimitedBody(request, maxSignInBodyBytes);
    password = new URLSearchParams(new TextDecoder("utf-8", { fatal: true }).decode(body)).get("password");
  } catch (error) {
    return reject(error instanceof BodyTooLargeError ? "Sign-in request is too large" : "Invalid sign-in request", error instanceof BodyTooLargeError ? 413 : 400);
  }
  if (typeof password !== "string" || Array.from(password).length > maxPasswordCharacters
      || !passwordMatches(password, ADMIN_SECRET)) {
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
