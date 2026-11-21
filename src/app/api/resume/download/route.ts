import type { NextRequest } from "next/server";
import { readActivePortfolioRelease } from "../../../../lib/portfolio/release";
import { readLimitedBody } from "../../../../lib/http/body";
import { type PortfolioProfile } from "../../../../lib/portfolio/profile";
import { readActiveResumeDownload } from "../../../../lib/resume/download";
import { supabaseRequest } from "../../../../lib/supabase/server";
import { enforceRateLimit } from "../../../../lib/security/rate-limit";

const headers = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };

function filenamePart(value: string | undefined) {
  const clean = (value ?? "").normalize("NFC").replace(/[\p{Cc}\p{Cf}<>:"/\\|?*]/gu, " ")
    .replace(/\s+/g, " ").replace(/^[. ]+|[. ]+$/g, "");
  let part = "";
  for (const character of clean) {
    if (Buffer.byteLength(part + character, "utf8") > 100) break;
    part += character;
  }
  return part.replace(/[. ]+$/g, "");
}

function inlineDisposition(profile: PortfolioProfile | null | undefined) {
  let stem = [filenamePart(profile?.name), filenamePart(profile?.title)].filter(Boolean).join(" - ") || "resume";
  if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(stem)) stem = `resume - ${stem}`;
  const filename = `${stem}.pdf`;
  const fallback = /^[\x20-\x7e]+$/.test(filename) ? filename.replace(/%/g, "_") : "resume.pdf";
  const encoded = encodeURIComponent(filename).replace(/['()*]/g, (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`);
  return `inline; filename="${fallback}"; filename*=UTF-8''${encoded}`;
}

export async function GET(request: NextRequest) {
  const limited = await enforceRateLimit(request, "resumeDownload");
  if (limited) return limited;
  try {
    const {state: portfolio, download: active} = await readActivePortfolioRelease(request.signal);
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

    const profile = portfolio?.activeResumeId === active.activeResumeId ? portfolio.profile : null;
    const current = await readActiveResumeDownload();
    if (!current?.approved || current.activeResumeId !== active.activeResumeId || current.storagePath !== active.storagePath) {
      return new Response(null, { status: 404, headers });
    }
    return new Response(bytes, {
      headers: { ...headers, "Content-Type": "application/pdf", "Content-Disposition": inlineDisposition(profile) },
    });
  } catch {
    return new Response(null, { status: 503, headers });
  }
}
