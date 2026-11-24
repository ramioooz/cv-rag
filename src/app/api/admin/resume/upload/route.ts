import type { NextRequest } from "next/server";
import { requireAdmin } from "../../../../../lib/admin/access";
import { prepareUploadedResume, previewResponse } from "../../../../../lib/resume/prepare";
import { enforceRateLimit } from "../../../../../lib/security/rate-limit";

export const maxDuration = 60;

export async function POST(request: NextRequest) {
  const denied = requireAdmin(request);
  if (denied) return denied;
  return await enforceRateLimit(request, "pdfPrepare", undefined, true) ?? previewResponse(() => prepareUploadedResume(request));
}
