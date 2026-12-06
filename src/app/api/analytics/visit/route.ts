import { createHmac } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { newVisitIdentity } from "../../../../lib/analytics/visitor";
import { chatClientId } from "../../../../lib/chat/client-id";
import { readLimitedBody } from "../../../../lib/http/body";
import { supabaseRequest } from "../../../../lib/supabase/server";

const pages = new Set(["home", "experience", "projects", "education", "skills", "contact"]);
const noStore = { "Cache-Control": "no-store" };
const visitorCookie = "portfolio_visitor";
const sessionCookie = "portfolio_session";

function skipped(request: NextRequest) {
  const host = request.nextUrl.hostname;
  const localHost = host === "localhost" || host === "127.0.0.1";
  const localTrackingEnabled = localHost && process.env.ANALYTICS_ENABLE_LOCAL === "true";
  const ua = request.headers.get("user-agent") ?? "";
  return ((process.env.NODE_ENV === "development" || localHost) && !localTrackingEnabled)
    || (!localTrackingEnabled && (request.headers.get("sec-gpc") === "1" || request.headers.get("dnt") === "1"))
    || !ua || /bot|crawler|spider|slurp|preview|facebookexternalhit|headless|lighthouse/i.test(ua);
}

export async function POST(request: NextRequest) {
  if (skipped(request)) return new Response(null, { status: 204, headers: noStore });
  if (request.headers.get("origin") !== request.nextUrl.origin
    || ![null, "same-origin"].includes(request.headers.get("sec-fetch-site"))) {
    return Response.json({ error: "Invalid visit origin." }, { status: 400, headers: noStore });
  }

  let pageKey: unknown;
  try {
    const body = JSON.parse(new TextDecoder().decode(await readLimitedBody(request, 256)));
    pageKey = body?.pageKey;
  } catch {
    return Response.json({ error: "Invalid visit." }, { status: 400, headers: noStore });
  }
  if (typeof pageKey !== "string" || !pages.has(pageKey)) {
    return Response.json({ error: "Invalid visit." }, { status: 400, headers: noStore });
  }

  try {
    const salt = process.env.IP_HASH_SALT!;
    const client = chatClientId(request.headers);
    const key = createHmac("sha256", salt).update(`portfolio-visit-limit:v1:${client}`).digest("hex");
    const admitted = await supabaseRequest("/rest/v1/rpc/check_rate_limit", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ p_ip_hash: key, p_max: 120, p_window: "60 seconds" }),
    });
    if (!admitted.ok) return new Response(null, { status: 503, headers: noStore });
    if (await admitted.json() !== true) return new Response(null, { status: 429, headers: noStore });

    const identity = newVisitIdentity(request.cookies.get(visitorCookie)?.value, request.cookies.get(sessionCookie)?.value);
    const stored = await supabaseRequest("/rest/v1/portfolio_analytics_events", {
      method: "POST", headers: { "Content-Type": "application/json", Prefer: "return=minimal" },
      body: JSON.stringify({ source: "public", event_type: "page_view", page_key: pageKey,
        visitor_id: identity.visitorId, session_id: identity.sessionId }),
    });
    if (!stored.ok) return new Response(null, { status: 503, headers: noStore });

    const response = new NextResponse(null, { status: 204, headers: noStore });
    const options = { httpOnly: true, sameSite: "lax" as const, secure: request.nextUrl.protocol === "https:", path: "/" };
    response.cookies.set(visitorCookie, identity.visitorCookie, { ...options, maxAge: 90 * 24 * 60 * 60 });
    response.cookies.set(sessionCookie, identity.sessionCookie, { ...options, maxAge: 30 * 60 });
    return response;
  } catch {
    return new Response(null, { status: 503, headers: noStore });
  }
}

export async function DELETE(request: NextRequest) {
  if (request.headers.get("origin") !== request.nextUrl.origin) {
    return Response.json({ error: "Invalid visit origin." }, { status: 400, headers: noStore });
  }
  const response = new NextResponse(null, { status: 204, headers: noStore });
  const options = { httpOnly: true, sameSite: "lax" as const, secure: request.nextUrl.protocol === "https:", path: "/", maxAge: 0 };
  response.cookies.set(visitorCookie, "", options);
  response.cookies.set(sessionCookie, "", options);
  return response;
}
