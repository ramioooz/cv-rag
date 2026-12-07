import { publicRequestIdentity } from "./request-identity";
import { supabaseRequest } from "../supabase/server";

const pages: Record<string, string> = {
  "/": "home",
  "/experience": "experience",
  "/projects": "projects",
  "/education": "education",
  "/skills": "skills",
  "/contact": "contact",
  "/privacy": "privacy",
};

export async function recordPublicPageRequest(pathname: string, headers: Headers, hostname: string): Promise<void> {
  const pageKey = pages[pathname.replace(/\/$/, "") || "/"];
  if (!pageKey) return;
  const identity = publicRequestIdentity(headers, hostname);
  try {
    await supabaseRequest("/rest/v1/portfolio_analytics_events", {
      method: "POST",
      headers: { "Content-Type": "application/json", Prefer: "return=minimal" },
      body: JSON.stringify({ source: "public", event_type: "page_request", page_key: pageKey,
        source_key: identity.sourceKey, country_code: identity.countryCode, environment: identity.environment }),
      signal: AbortSignal.timeout(1500),
    });
  } catch { /* Analytics failures must never interrupt a public page request. */ }
}
