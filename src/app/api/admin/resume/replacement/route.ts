import type { NextRequest } from "next/server";
import { requireAdmin } from "../../../../../lib/admin/access";
import { BodyTooLargeError, readLimitedBody } from "../../../../../lib/http/body";
import { approveResumeReplacementChunks, approveResumeReplacementProfile, readResumeReplacement, saveResumeReplacementChunks, saveResumeReplacementProfile, ReplacementError } from "../../../../../lib/resume/replacement";
import { resumeIdPattern } from "../../../../../lib/resume/download";
import { enforceRateLimit } from "../../../../../lib/security/rate-limit";

const headers = { "Cache-Control":"no-store" };
function failure(error: unknown) {
  return Response.json({error:error instanceof ReplacementError ? error.message : error instanceof BodyTooLargeError
    ? "The replacement review is too large." : "The replacement review is temporarily unavailable. Try again."},
  {status:error instanceof ReplacementError ? error.status : error instanceof BodyTooLargeError ? 413 : 503,headers});
}
export async function GET(request: NextRequest) {
  const denied = requireAdmin(request);
  if (denied) return denied;
  try {
    const ids=request.nextUrl.searchParams.getAll("ingestionId");
    if (ids.length !== 1 || !resumeIdPattern.test(ids[0])) throw new ReplacementError(400,"Select one prepared replacement.");
    const signal=AbortSignal.any([request.signal,AbortSignal.timeout(15_000)]);
    const limited=await enforceRateLimit(request,"consentRead",signal);
    if (limited) return limited;
    return Response.json(await readResumeReplacement(ids[0],signal),{headers});
  } catch (error) { return failure(error); }
}
export async function POST(request: NextRequest) {
  const denied=requireAdmin(request);
  if (denied) return denied;
  try {
    let input: unknown;
    try { input=JSON.parse(new TextDecoder().decode(await readLimitedBody(request,512*1024))); }
    catch (error) {
      if (error instanceof BodyTooLargeError) throw error;
      throw new ReplacementError(400,"Provide a valid replacement review.");
    }
    if (!input || typeof input !== "object" || Array.isArray(input) || !("ingestionId" in input)
        || typeof input.ingestionId !== "string" || !resumeIdPattern.test(input.ingestionId)) throw new ReplacementError(400,"Select a prepared replacement.");
    const signal=AbortSignal.any([request.signal,AbortSignal.timeout(15_000)]);
    const limited=await enforceRateLimit(request,"pdfPrepare",signal);
    if (limited) return limited;
    const {ingestionId,action,...edit}=input as Record<string,unknown>;
    const candidateId = ingestionId as string;
    if (action === "saveChunks") return Response.json(await saveResumeReplacementChunks(candidateId,edit as never,signal),{headers});
    if (action === "approveChunks") return Response.json(await approveResumeReplacementChunks(candidateId,(edit as {expectedRevision:number}).expectedRevision,signal),{headers});
    if (action === "saveProfile") return Response.json(await saveResumeReplacementProfile(candidateId,edit as never,signal),{headers});
    if (action === "approveProfile") return Response.json(await approveResumeReplacementProfile(candidateId,(edit as {expectedRevision:number}).expectedRevision,signal),{headers});
    throw new ReplacementError(400,"Choose a valid replacement workflow action.");
  } catch (error) { return failure(error); }
}
