import type { NextRequest } from "next/server";
import { requireAdminWizardRequestAccess } from "../../../../lib/admin/wizard-request-access";
import { generateResumeAnswer } from "../../../../lib/chat/answer";
import { ChatRequestError, parseChatRequest } from "../../../../lib/chat/request";
import { diagnoseResumeContext, retrievePreparedResumeContext } from "../../../../lib/chat/retrieval";
import { enforceRateLimit } from "../../../../lib/security/rate-limit";
import { adminErrorDetail } from "../../../../lib/admin/error-detail";

export const maxDuration = 30;

const headers = { "Cache-Control": "no-store" };

function optionalNumber(params: URLSearchParams, name: string, pattern: RegExp) {
  const values = params.getAll(name);
  if (!values.length) return undefined;
  if (values.length !== 1 || !pattern.test(values[0])) {
    throw new ChatRequestError("Use a whole-number chunk limit from 1 to 5.", 400);
  }
  return Number(values[0]);
}

export async function POST(request: NextRequest) {
  const denied = await requireAdminWizardRequestAccess(request);
  if (denied) return denied;

  try {
    const params = new URL(request.url).searchParams;
    const limit = optionalNumber(params, "limit", /^[1-5]$/);
    const previewIds = params.getAll("previewId");
    const previewId = previewIds[0];
    if (previewIds.length > 1 || (previewId !== undefined && !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(previewId))) {
      throw new ChatRequestError("Select a valid prepared résumé to test.", 400);
    }
    const { question, messages } = await parseChatRequest(request);
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(25_000)]);
    const limited = await enforceRateLimit(request, "adminTestChat", signal, true);
    if (limited) return limited;
    const options = { limit, signal, history: messages.slice(0, -1) };
    const { activeResumeId, chunks, search } = previewId
      ? await retrievePreparedResumeContext(previewId, question, options)
      : await diagnoseResumeContext(question, options);
    const answer = await generateResumeAnswer(question, messages.slice(0, -1), chunks, signal);
    return Response.json({ answer, chunks, activeResumeId, search }, { headers });
  } catch (error) {
    return Response.json(
      { error: error instanceof ChatRequestError ? error.message : adminErrorDetail(error, "Test chat failed.") },
      { status: error instanceof ChatRequestError ? error.status : 503, headers },
    );
  }
}
