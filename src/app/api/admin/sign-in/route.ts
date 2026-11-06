import { NextResponse } from "next/server";
import {
  createSession, passwordMatches, sessionCookie, sessionLifetime,
} from "../../../../lib/admin/session";

function reject(message: string, status: number) {
  return new Response(message, { status, headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  const url = new URL(request.url);
  if (request.headers.get("origin") !== url.origin) {
    return reject("Forbidden", 403);
  }

  const { ADMIN_SECRET, ADMIN_SESSION_SECRET, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY } = process.env;
  if (!ADMIN_SECRET || !ADMIN_SESSION_SECRET || Buffer.byteLength(ADMIN_SESSION_SECRET) < 32
      || !SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
    return reject("Sign-in is unavailable", 503);
  }

  try {
    const admission = await fetch(new URL("/rest/v1/rpc/check_rate_limit", SUPABASE_URL), {
      method: "POST",
      headers: {
        apikey: SUPABASE_SERVICE_ROLE_KEY,
        ...(SUPABASE_SERVICE_ROLE_KEY.startsWith("sb_secret_")
          ? {}
          : { Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}` }),
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        p_ip_hash: "admin-sign-in",
        p_max: 10,
        p_window: "5 minutes",
      }),
      cache: "no-store",
      signal: AbortSignal.timeout(5000),
    });
    if (!admission.ok) return reject("Sign-in is unavailable", 503);
    const allowed: unknown = await admission.json();
    if (allowed === false) return reject("Too many sign-in attempts. Try again later.", 429);
    if (allowed !== true) return reject("Sign-in is unavailable", 503);
  } catch {
    return reject("Sign-in is unavailable", 503);
  }

  const form = await request.formData().catch(() => null);
  const password = form?.get("password");
  if (typeof password !== "string" || !passwordMatches(password, ADMIN_SECRET)) {
    return reject("Invalid credentials", 401);
  }

  const response = NextResponse.redirect(new URL("/admin", url), 303);
  response.headers.set("Cache-Control", "no-store");
  response.cookies.set(sessionCookie, createSession(ADMIN_SESSION_SECRET), {
    httpOnly: true,
    secure: url.protocol === "https:",
    sameSite: "strict",
    path: "/",
    maxAge: sessionLifetime,
  });
  return response;
}
