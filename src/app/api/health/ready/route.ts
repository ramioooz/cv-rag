import { supabaseRequest } from "../../../../lib/supabase/server";

export const dynamic = "force-dynamic";
export const maxDuration = 5;
const headers = { "Cache-Control": "no-store" };

export async function GET(request: Request) {
  try {
    const response = await supabaseRequest("/rest/v1/ingestion_attempts?select=id&limit=1", {
      method: "HEAD",
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(3000)]),
    });
    if (response.ok) return Response.json({ status: "ready" }, { headers });
  } catch {
    // Dependency failures are reported through the same public status.
  }
  return Response.json({ status: "unavailable" }, { status: 503, headers });
}
