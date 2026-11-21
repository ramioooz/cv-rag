import type { NextRequest } from "next/server";
import { requireAdmin } from "../../../../../lib/admin/access";
import { BodyTooLargeError, readLimitedBody } from "../../../../../lib/http/body";
import { publishResumeReplacement, ReplacementError } from "../../../../../lib/resume/replacement";
import { resumeIdPattern } from "../../../../../lib/resume/download";
import { enforceRateLimit } from "../../../../../lib/security/rate-limit";

export const maxDuration = 60;
const headers = { "Cache-Control":"no-store" };

export async function POST(request: NextRequest) {
  const denied = requireAdmin(request);
  if (denied) return denied;
  try {
    let input: unknown;
    try { input = JSON.parse(new TextDecoder().decode(await readLimitedBody(request,512*1024))); }
    catch (error) {
      if (error instanceof BodyTooLargeError) throw error;
      throw new ReplacementError(400,"Provide an exact saved replacement review.");
    }
    if (!input || typeof input !== "object" || Array.isArray(input)
        || Object.keys(input).some(key=>!["ingestionId","revision","reviewHash"].includes(key))
        || !("ingestionId" in input) || typeof input.ingestionId !== "string" || !resumeIdPattern.test(input.ingestionId)
        || !("revision" in input) || typeof input.revision !== "number" || !Number.isSafeInteger(input.revision) || input.revision < 1
        || !("reviewHash" in input) || typeof input.reviewHash !== "string" || !/^[a-f0-9]{64}$/.test(input.reviewHash)) {
      throw new ReplacementError(400,"Save and review the complete replacement before publishing.");
    }
    const signal = AbortSignal.any([request.signal,AbortSignal.timeout(50_000)]);
    const limited = await enforceRateLimit(request,"resumePublish",signal);
    if (limited) return limited;
    const result = await publishResumeReplacement(input.ingestionId,input.revision,input.reviewHash,signal);
    return Response.json(result,{status:"status" in result ? 202 : 200,headers});
  } catch (error) {
    return Response.json({error:error instanceof ReplacementError ? error.message
      : error instanceof BodyTooLargeError ? "The replacement request is too large." : "Could not confirm replacement publication. Check its status before trying again."},
    {status:error instanceof ReplacementError ? error.status : error instanceof BodyTooLargeError ? 413 : 503,headers});
  }
}
