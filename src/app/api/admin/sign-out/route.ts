import { NextResponse, type NextRequest } from "next/server";
import { adminCookieOptions, requireAdmin } from "../../../../lib/admin/access";
import { sessionCookie } from "../../../../lib/admin/session";

export async function POST(request: NextRequest) {
  const denied = requireAdmin(request);
  if (denied) return denied;

  // The POST guard verified this origin against the server configuration.
  const url = new URL(request.headers.get("origin")!);
  const response = NextResponse.redirect(new URL("/admin/sign-in", url), 303);
  response.headers.set("Cache-Control", "no-store");
  response.cookies.set(sessionCookie, "", { ...adminCookieOptions(url), maxAge: 0 });
  return response;
}
