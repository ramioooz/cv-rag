import type { NextRequest } from "next/server";
import { requireAdminWizardRequestAccess } from "../../../../../lib/admin/wizard-request-access";
import { embedResumeChunks } from "../../../../../lib/ai/embeddings";
import { getPreparedEmbeddingConfiguration } from "../../../../../lib/ai/provider-settings";
import { PreviewError, readLimitedBody } from "../../../../../lib/resume/prepare";
import { getPreparedPiiRedactionEnabled } from "../../../../../lib/resume/prepared-pii-settings";
import { redactResumeText } from "../../../../../lib/resume/redaction";
import { enforceRateLimit } from "../../../../../lib/security/rate-limit";
import { hasInstructionOverride } from "../../../../../lib/security/untrusted-text";
import { supabaseRequest } from "../../../../../lib/supabase/server";
import { adminErrorDetail, adminResponseError } from "../../../../../lib/admin/error-detail";

export const maxDuration = 60;
const idPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const headers = { "Cache-Control": "no-store" };
const rpc = (name: string, body: object, signal: AbortSignal) => supabaseRequest(`/rest/v1/rpc/${name}`, {
  method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal,
});

async function rpcError(response: Response, fallback: string) {
  return adminResponseError(response, fallback);
}

export async function POST(request: NextRequest) {
  const denied = await requireAdminWizardRequestAccess(request);
  if (denied) return denied;

  try {
    let input: { action?: unknown; ingestionId?: unknown; contents?: unknown } | null;
    try { input = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(await readLimitedBody(request, 512 * 1024))); }
    catch { input = null; }
    if (!input || typeof input.ingestionId !== "string" || !idPattern.test(input.ingestionId)) {
      throw new PreviewError("Select a valid prepared résumé.", 400);
    }
    const signal = AbortSignal.timeout(50_000);
    let response: Response;
    if (input.action === "approve_chunks") {
      const contents = input.contents;
      if (!Array.isArray(contents) || !contents.length || contents.some((content) =>
        typeof content !== "string" || !content.trim() || content.length > 16_384 || content.includes("\0")
      )) throw new PreviewError("Each reviewed chunk must contain valid text.", 400);
      if (await getPreparedPiiRedactionEnabled(input.ingestionId, signal)
        && contents.some((content) => redactResumeText(content).categories.length > 0)) {
        throw new PreviewError("The reviewed text still contains recognizable private details. Remove them before approval.", 400);
      }
      if (hasInstructionOverride(contents.join("\n"))) {
        throw new PreviewError("Remove text that looks like a model instruction before approval.", 400);
      }
      const limited = await enforceRateLimit(request, "resumePublish", signal, true);
      if (limited) return limited;
      const reuseResponse = await rpc("prepared_resume_embeddings_match", {
        p_ingestion_id: input.ingestionId, p_contents: contents,
      }, signal);
      if (!reuseResponse.ok) throw new PreviewError(await rpcError(reuseResponse, "Could not validate the prepared résumé."), 502);
      const reuseEmbeddings = await reuseResponse.json().catch(() => false) === true;
      let embeddings: number[][] | null = null;
      if (!reuseEmbeddings) {
        try { embeddings = await embedResumeChunks(contents, signal, await getPreparedEmbeddingConfiguration(input.ingestionId)); }
        catch (error) { throw new PreviewError(adminErrorDetail(error, "Could not create embeddings. Check the provider configuration."), 502); }
      }
      response = await rpc("approve_prepared_resume_chunks", {
        p_ingestion_id: input.ingestionId, p_contents: contents, p_embeddings: embeddings,
      }, signal);
    } else if (input.action === "return_to_editing") {
      response = await rpc("return_prepared_resume_to_editing", { p_ingestion_id: input.ingestionId }, signal);
    } else if (input.action === "return_to_testing") {
      response = await rpc("return_prepared_resume_to_testing", { p_ingestion_id: input.ingestionId }, signal);
    } else if (input.action === "approve_test") {
      response = await rpc("advance_prepared_resume_to_profile_review", { p_ingestion_id: input.ingestionId }, signal);
    } else {
      throw new PreviewError("Choose a valid review action.", 400);
    }
    if (response.status === 409) {
      throw new PreviewError(await rpcError(response, "This prepared résumé has changed or is no longer available. Prepare it again."), 409);
    }
    if (!response.ok) {
      throw new PreviewError(await rpcError(response, "Could not save the prepared résumé review. Try again."), 502);
    }
    return Response.json(await response.json().catch(() => ({})), { headers });
  } catch (error) {
    const message = error instanceof PreviewError ? error.message : adminErrorDetail(error, "Could not save the prepared résumé review.");
    return Response.json({ error: message }, { status: error instanceof PreviewError ? error.status : 503, headers });
  }
}
