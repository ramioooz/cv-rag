import type { NextRequest } from "next/server";
import { readActivePortfolioProfile } from "../../../../lib/portfolio/profile";
import { supabaseRequest } from "../../../../lib/supabase/server";

const headers = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };

export async function GET(request: NextRequest) {
  try {
    const active = await readActivePortfolioProfile();
    const portrait = active.profile?.portrait;
    const requested = request.nextUrl.searchParams.get("path");
    if (!portrait || (requested !== null && requested !== portrait)
      || !portrait.startsWith(`portraits/${active.activeResumeId}/`)) {
      return new Response(null, { status: 404, headers });
    }
    const result = await supabaseRequest(`/storage/v1/object/authenticated/files/${portrait}`);
    if (!result.ok) return new Response(null, { status: result.status === 404 ? 404 : 503, headers });
    return new Response(result.body, { headers: { ...headers, "Content-Type": "image/jpeg" } });
  } catch {
    return new Response(null, { status: 503, headers });
  }
}
