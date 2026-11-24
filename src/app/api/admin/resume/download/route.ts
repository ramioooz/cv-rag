import type { NextRequest } from "next/server";
import { requireAdmin } from "../../../../../lib/admin/access";
import { BodyTooLargeError, readLimitedBody } from "../../../../../lib/http/body";
import { readActiveResumeDownload, resumeIdPattern, setResumeDownloadConsent } from "../../../../../lib/resume/download";
import { enforceRateLimit } from "../../../../../lib/security/rate-limit";
import { adminErrorDetail } from "../../../../../lib/admin/error-detail";

const headers = { "Cache-Control": "no-store" };

function fail(error: string, status: number) {
  return Response.json({ error }, { status, headers });
}

export async function GET(request: NextRequest) {
  const denied = requireAdmin(request);
  if (denied) return denied;
  const limited = await enforceRateLimit(request, "consentRead", undefined, true);
  if (limited) return limited;
  try {
    const active = await readActiveResumeDownload();
    return Response.json(active && {
      activeResumeId: active.activeResumeId, filename: active.filename, approved: active.approved,
    }, { headers });
  } catch (error) {
    return fail(adminErrorDetail(error, "Could not read CV access approval."), 503);
  }
}

export async function POST(request: NextRequest) {
  const denied = requireAdmin(request);
  if (denied) return denied;

  let input: { ingestionId?: unknown; approved?: unknown } | null;
  try {
    input = JSON.parse(new TextDecoder().decode(await readLimitedBody(request, 4096)));
  } catch (error) {
    return error instanceof BodyTooLargeError
      ? fail("The approval request is too large.", 413)
      : fail("Invalid download approval request.", 400);
  }
  if (typeof input?.ingestionId !== "string" || !resumeIdPattern.test(input.ingestionId)
    || typeof input.approved !== "boolean") {
    return fail("Select an active resume and choose whether to allow downloads.", 400);
  }
  const limited = await enforceRateLimit(request, "consentUpdate", undefined, true);
  if (limited) return limited;
  try {
    const status = await setResumeDownloadConsent(input.ingestionId, input.approved);
    return status === "stale"
      ? fail("The active resume changed. Refresh the page and review download approval again.", 409)
      : Response.json({ approved: input.approved }, { headers });
  } catch (error) {
    return fail(adminErrorDetail(error, "Could not save CV access approval."), 503);
  }
}
