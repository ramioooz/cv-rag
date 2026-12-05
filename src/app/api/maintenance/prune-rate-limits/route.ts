import { passwordMatches } from "../../../../lib/admin/session";
import { supabaseRequest } from "../../../../lib/supabase/server";
import { enforceRateLimit } from "../../../../lib/security/rate-limit";

const headers = { "Cache-Control": "no-store" };

export async function POST(request: Request) {
  const secret = process.env.KEEP_ALIVE_SECRET;
  const token = /^Bearer (\S+)$/i.exec(request.headers.get("authorization") ?? "")?.[1];
  if (!token || !secret || !passwordMatches(token, secret)) {
    return Response.json({ error: "Unauthorized" }, { status: 401, headers });
  }

  const unavailable = () => Response.json({ error: "Maintenance is unavailable. Try again." }, { status: 503, headers });
  const days = Number(process.env.RATE_LIMIT_RETENTION_DAYS?.trim() || "7");
  if (!Number.isInteger(days) || days < 1 || days > 365) return unavailable();
  const analyticsDays = Number(process.env.ANALYTICS_RETENTION_DAYS?.trim() || "90");
  if (!Number.isInteger(analyticsDays) || analyticsDays < 1 || analyticsDays > 365) return unavailable();
  const limited = await enforceRateLimit(request, "maintenance");
  if (limited) return limited;

  try {
    const response = await supabaseRequest("/rest/v1/rpc/prune_rate_limits", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ p_retention_days: days }),
    });
    if (!response.ok) return unavailable();
    const deleted: unknown = await response.json();
    if (typeof deleted !== "number" || !Number.isSafeInteger(deleted) || deleted < 0) return unavailable();
    const analyticsResponse = await supabaseRequest("/rest/v1/rpc/prune_portfolio_analytics", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ p_retention_days: analyticsDays }),
    });
    if (!analyticsResponse.ok) return unavailable();
    const analyticsDeleted: unknown = await analyticsResponse.json();
    if (typeof analyticsDeleted !== "number" || !Number.isSafeInteger(analyticsDeleted) || analyticsDeleted < 0) return unavailable();
    return Response.json({ deleted, analyticsDeleted }, { headers });
  } catch {
    return unavailable();
  }
}
