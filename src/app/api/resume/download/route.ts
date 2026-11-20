import type { NextRequest } from "next/server";
import { readLimitedBody } from "../../../../lib/http/body";
import { readActiveResumeDownload } from "../../../../lib/resume/download";
import { supabaseRequest } from "../../../../lib/supabase/server";

const headers = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };

export async function GET(request: NextRequest) {
  try {
    const active = await readActiveResumeDownload();
    const requested = request.nextUrl.searchParams.get("ingestionId");
    if (!active?.approved || !active.storagePath || (requested !== null && requested !== active.activeResumeId)) {
      return new Response(null, { status: 404, headers });
    }

    const path = active.storagePath.split("/").map(encodeURIComponent).join("/");
    const result = await supabaseRequest(`/storage/v1/object/authenticated/resumes/${path}`);
    if (!result.ok) return new Response(null, { status: result.status === 404 ? 404 : 503, headers });
    const bytes = await readLimitedBody(result, 4 * 1024 * 1024);
    if (new TextDecoder().decode(bytes.subarray(0, 5)) !== "%PDF-") {
      return new Response(null, { status: 503, headers });
    }

    const current = await readActiveResumeDownload();
    if (!current?.approved || current.activeResumeId !== active.activeResumeId || current.storagePath !== active.storagePath) {
      return new Response(null, { status: 404, headers });
    }
    return new Response(bytes, {
      headers: { ...headers, "Content-Type": "application/pdf", "Content-Disposition": 'attachment; filename="resume.pdf"' },
    });
  } catch {
    return new Response(null, { status: 503, headers });
  }
}
