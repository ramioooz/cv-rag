import type { NextRequest } from "next/server";
import { requireAdminWizardRequestAccess } from "../../../../../lib/admin/wizard-request-access";
import { stageUploadedResume, previewResponse } from "../../../../../lib/resume/prepare";
import { enforceRateLimit } from "../../../../../lib/security/rate-limit";

export const maxDuration = 60;

export async function POST(request: NextRequest) {
  const denied = await requireAdminWizardRequestAccess(request);
  if (denied) return denied;
  return await enforceRateLimit(request, "pdfPrepare", undefined, true) ?? previewResponse(() => stageUploadedResume(request));
}
