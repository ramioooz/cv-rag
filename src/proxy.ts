import type { NextFetchEvent, NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { recordPublicPageRequest } from "./lib/analytics/page-request";

function isPrefetch(request: NextRequest) {
  return request.headers.has("next-router-prefetch")
    || request.headers.has("next-router-segment-prefetch")
    || /prefetch/i.test(request.headers.get("purpose") ?? "")
    || /prefetch/i.test(request.headers.get("sec-purpose") ?? "");
}

export function proxy(request: NextRequest, event: NextFetchEvent) {
  if (request.method === "GET" && !isPrefetch(request)) {
    event.waitUntil(recordPublicPageRequest(request.nextUrl.pathname, request.headers, request.nextUrl.hostname));
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/", "/experience", "/projects", "/education", "/skills", "/contact", "/privacy"],
};
