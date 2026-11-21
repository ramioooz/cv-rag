import type { NextRequest } from "next/server";
import { requireAdmin } from "../../../../../lib/admin/access";
import { generateResumeAnswer } from "../../../../../lib/chat/answer";
import { parseChatRequest } from "../../../../../lib/chat/request";
import { searchTerms } from "../../../../../lib/chat/query";
import { readResumeReplacement, ReplacementError } from "../../../../../lib/resume/replacement";
import { resumeIdPattern } from "../../../../../lib/resume/download";
import { enforceRateLimit } from "../../../../../lib/security/rate-limit";

export const maxDuration = 30;
const headers = { "Cache-Control": "no-store" };
function stem(term: string) { return term.replace(/(?:ing|ed|es|s)$/u, ""); }

export async function POST(request: NextRequest) {
  const denied = requireAdmin(request);
  if (denied) return denied;
  try {
    const ids = request.nextUrl.searchParams.getAll("ingestionId");
    if (ids.length !== 1 || !resumeIdPattern.test(ids[0])) throw new ReplacementError(400, "Select a prepared candidate CV.");
    const { question, messages } = await parseChatRequest(request);
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(25_000)]);
    const limited = await enforceRateLimit(request, "adminTestChat", signal);
    if (limited) return limited;
    const candidate = await readResumeReplacement(ids[0], signal);
    if (candidate.status !== "draft" || !["prepared", "chunks_approved", "profile_draft", "profile_approved"].includes(candidate.workflowStage)) {
      throw new ReplacementError(409, "Reload the candidate before testing its chunks.");
    }
    const terms = searchTerms(question).map(stem);
    const chunks = candidate.chunks.map((chunk, index) => {
      const words = new Set(searchTerms(chunk.content, 512).map(stem));
      return { ...chunk, id: `${candidate.ingestionId}:${index}`, score: terms.reduce((score, term) => score + Number(words.has(term)), 0) };
    }).sort((a, b) => b.score - a.score || Number(a.id.split(":").at(-1)) - Number(b.id.split(":").at(-1)))
      .slice(0, 5).map(({ id, content, metadata, score }) => ({ id, content, metadata, score }));
    const answer = await generateResumeAnswer(question, messages.slice(0, -1), chunks, signal);
    return Response.json({ answer, chunks, ingestionId: candidate.ingestionId }, { headers });
  } catch (error) {
    const errorStatus = error && typeof error === "object" && "status" in error && typeof error.status === "number" ? error.status : 503;
    const status = error instanceof ReplacementError ? error.status : errorStatus;
    const message = error instanceof ReplacementError ? error.message
      : status === 400 ? "Ask a valid question about this candidate CV."
      : "Candidate chat is temporarily unavailable. Check the request allowance and try again.";
    return Response.json({ error: message }, { status, headers });
  }
}
