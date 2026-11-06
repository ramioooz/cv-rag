import { NextResponse, type NextRequest } from "next/server";
import { adminCookieOptions, requireAdmin } from "../../../../lib/admin/access";
import { sessionCookie } from "../../../../lib/admin/session";

export async function POST(request: NextRequest) {
  const denied = requireAdmin(request);
  if (denied) return denied;

  const url = new URL(request.url);
  const response = NextResponse.redirect(new URL("/admin/sign-in", url), 303);
  response.headers.set("Cache-Control", "no-store");
  response.cookies.set(sessionCookie, "", { ...adminCookieOptions(url), maxAge: 0 });
  return response;
}
