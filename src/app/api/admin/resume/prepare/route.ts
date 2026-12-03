import type { NextRequest } from "next/server";
import { requireAdminWizardRequestAccess } from "../../../../../lib/admin/wizard-request-access";
import { enforceRateLimit } from "../../../../../lib/security/rate-limit";
import { PreviewError, prepareStagedResume, prepareStoredResume, previewResponse, readLimitedBody } from "../../../../../lib/resume/prepare";

export const maxDuration = 60;

export async function POST(request: NextRequest) {
  const denied = await requireAdminWizardRequestAccess(request);
  if (denied) return denied;
  const limited = await enforceRateLimit(request, "pdfPrepare", undefined, true);
  if (limited) return limited;
  return previewResponse(async () => {
    let input: { ingestionId?: unknown; storagePath?: unknown } | null;
    try { input = JSON.parse(new TextDecoder().decode(await readLimitedBody(request, 4096))); }
    catch { throw new PreviewError("Send a valid résumé preparation request.", 400); }
    if (typeof input?.ingestionId === "string") return prepareStagedResume(input.ingestionId);
    if (typeof input?.storagePath === "string") return prepareStoredResume(input.storagePath);
    throw new PreviewError("Choose an uploaded or active résumé to prepare.", 400);
  });
}
