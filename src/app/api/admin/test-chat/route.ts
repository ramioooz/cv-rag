import type { NextRequest } from "next/server";
import { requireAdmin } from "../../../../lib/admin/access";
import { generateResumeAnswer } from "../../../../lib/chat/answer";
import { ChatRequestError, parseChatRequest } from "../../../../lib/chat/request";
import { diagnoseResumeContext } from "../../../../lib/chat/retrieval";
import { enforceRateLimit } from "../../../../lib/security/rate-limit";

export const maxDuration = 30;

const headers = { "Cache-Control": "no-store" };

function optionalNumber(params: URLSearchParams, name: string, pattern: RegExp) {
  const values = params.getAll(name);
  if (!values.length) return undefined;
  if (values.length !== 1 || !pattern.test(values[0])) {
    throw new ChatRequestError("Use a threshold from 0 to 1 and a whole-number limit from 1 to 5.", 400);
  }
  return Number(values[0]);
}

export async function POST(request: NextRequest) {
  const denied = requireAdmin(request);
  if (denied) return denied;

  try {
    const params = new URL(request.url).searchParams;
    const threshold = optionalNumber(params, "threshold", /^(?:0(?:\.\d+)?|1(?:\.0+)?)$/);
    const limit = optionalNumber(params, "limit", /^[1-5]$/);
    const { question, messages } = await parseChatRequest(request);
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(25_000)]);
    const limited = await enforceRateLimit(request, "adminTestChat", signal);
    if (limited) return limited;
    const { activeResumeId, chunks, search } = await diagnoseResumeContext(question, { threshold, limit, signal, history: messages.slice(0, -1) });
    const answer = await generateResumeAnswer(question, messages.slice(0, -1), chunks, signal);
    return Response.json({ answer, chunks, activeResumeId, search }, { headers });
  } catch (error) {
    return Response.json(
      { error: error instanceof ChatRequestError ? error.message : "Test chat is temporarily unavailable. Try again." },
      { status: error instanceof ChatRequestError ? error.status : 503, headers },
    );
  }
}
