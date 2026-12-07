import type { NextRequest } from "next/server";
import { requireAdmin } from "../../../../lib/admin/access";
import { adminErrorDetail, adminResponseError } from "../../../../lib/admin/error-detail";
import { supabaseRequest } from "../../../../lib/supabase/server";

const headers = { "Cache-Control": "no-store" };
const datePattern = /^\d{4}-\d{2}-\d{2}$/;
const pages = new Set(["home", "experience", "projects", "education", "skills", "contact", "privacy", "other"]);
const activities = new Set(["page_request", "chat_request", "embedding_request", "rate_limit"]);
const parameters = new Set(["from", "to", "page", "activity", "country", "limit", "offset"]);

function fail(error: string, status: number) {
  return Response.json({ error }, { status, headers });
}

function dateParameter(value: string | null, fallback: string): Date | null {
  const date = value ?? fallback;
  if (!datePattern.test(date)) return null;
  const parsed = new Date(`${date}T00:00:00.000Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date ? parsed : null;
}

function integerParameter(value: string | null, fallback: number, maximum: number): number | null {
  if (value === null) return fallback;
  if (!/^(?:0|[1-9]\d*)$/.test(value)) return null;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed <= maximum ? parsed : null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export async function GET(request: NextRequest) {
  const denied = requireAdmin(request);
  if (denied) return denied;

  const query = request.nextUrl.searchParams;
  if ([...query.keys()].some(key => !parameters.has(key))
    || [...parameters].some(key => query.getAll(key).length > 1)) {
    return fail("Use supported analytics filters and provide each filter once.", 400);
  }

  const today = new Date();
  const todayUtc = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()));
  const defaultTo = todayUtc.toISOString().slice(0, 10);
  const defaultFrom = new Date(todayUtc.getTime() - 29 * 86_400_000).toISOString().slice(0, 10);
  const from = dateParameter(query.get("from"), defaultFrom);
  const to = dateParameter(query.get("to"), defaultTo);
  if (!from || !to) return fail("Dates must use the YYYY-MM-DD format.", 400);
  const toExclusive = new Date(to.getTime() + 86_400_000);
  const durationDays = (toExclusive.getTime() - from.getTime()) / 86_400_000;
  if (durationDays < 1 || durationDays > 90 || to > todayUtc) {
    return fail("Choose a date range within the last 90 UTC days.", 400);
  }

  const page = query.get("page");
  const activity = query.get("activity");
  const country = query.get("country");
  if ((page !== null && !pages.has(page)) || (activity !== null && !activities.has(activity))) {
    return fail("Choose a supported page and activity filter.", 400);
  }
  if (country !== null && !(/^[A-Z]{2}$/.test(country) || country === "LOCALHOST" || country === "UNKNOWN")) {
    return fail("Choose a supported country or environment.", 400);
  }
  if (page !== null && activity !== null && activity !== "page_request") {
    return fail("A page filter can only be combined with page requests.", 400);
  }

  const limit = integerParameter(query.get("limit"), 25, 100);
  const offset = integerParameter(query.get("offset"), 0, 50_000);
  if (limit === null || limit < 1 || offset === null) {
    return fail("Use a page size from 1 to 100 and an offset from 0 to 50,000.", 400);
  }

  const granularity = durationDays <= 31 ? "day" : "month";
  try {
    const response = await supabaseRequest("/rest/v1/rpc/read_portfolio_analytics", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        p_from: from.toISOString(), p_to: toExclusive.toISOString(),
        p_page: page, p_activity: activity, p_limit: limit, p_offset: offset,
        p_granularity: granularity, p_country: country,
      }),
    });
    if (!response.ok) return fail(await adminResponseError(response, "Could not read portfolio analytics."), 503);
    const result: unknown = await response.json();
    if (!isRecord(result) || result.timezone !== "UTC" || !isRecord(result.summary)
      || !Array.isArray(result.trends) || !Array.isArray(result.providers) || !isRecord(result.sources)
      || !Array.isArray(result.sources.items) || !Array.isArray(result.countries)) {
      return fail("The analytics response was invalid.", 503);
    }
    return Response.json(result, { headers });
  } catch (error) {
    return fail(adminErrorDetail(error, "Could not read portfolio analytics."), 503);
  }
}
