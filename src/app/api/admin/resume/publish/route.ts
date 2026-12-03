import type { NextRequest } from "next/server";
import { requireAdminWizardRequestAccess } from "../../../../../lib/admin/wizard-request-access";
import { embedResumeChunks } from "../../../../../lib/ai/embeddings";
import { getPreparedEmbeddingConfiguration } from "../../../../../lib/ai/provider-settings";
import { PreviewError, readLimitedBody, recordIngestionFailure } from "../../../../../lib/resume/prepare";
import { getPreparedPiiRedactionEnabled } from "../../../../../lib/resume/prepared-pii-settings";
import { redactResumeText } from "../../../../../lib/resume/redaction";
import { hasInstructionOverride } from "../../../../../lib/security/untrusted-text";
import { supabaseRequest } from "../../../../../lib/supabase/server";
import { enforceRateLimit } from "../../../../../lib/security/rate-limit";
import { adminErrorDetail, adminResponseError } from "../../../../../lib/admin/error-detail";

export const maxDuration = 60;

const idPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const staleMessage = "This preview is out of date or unavailable. Prepare the PDF again.";
const publicationError = "Could not confirm publication. Try again to check its status.";
const headers = { "Cache-Control": "no-store" };

function rpc(name: string, body: object, signal: AbortSignal) {
  return supabaseRequest(`/rest/v1/rpc/${name}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });
}

function readableError(error: unknown, fallback: string) {
  return adminErrorDetail(error, fallback);
}

async function responseError(response: Response, fallback: string) {
  return adminResponseError(response, fallback);
}

export async function POST(request: NextRequest) {
  const denied = await requireAdminWizardRequestAccess(request);
  if (denied) return denied;

  let attemptedPublication: string | undefined;
  try {
    const bytes = await readLimitedBody(request, 512 * 1024);
    let input: { ingestionId?: unknown; contents?: unknown } | null;
    try {
      input = JSON.parse(new TextDecoder().decode(bytes));
    } catch {
      input = null;
    }
    if (typeof input?.ingestionId !== "string" || !idPattern.test(input.ingestionId)) {
      throw new PreviewError("Select a prepared resume to publish.", 400);
    }

    const { contents } = input;
    const signal = AbortSignal.timeout(50_000);
    if (!Array.isArray(contents) || !contents.length || contents.some((content) =>
      typeof content !== "string" || !content.trim() || content.length > 16_384 || content.includes("\0")
    )) {
      throw new PreviewError("Each reviewed chunk must contain valid text.", 400);
    }
    if (await getPreparedPiiRedactionEnabled(input.ingestionId, signal)
      && contents.some((content) => redactResumeText(content).categories.length > 0)) {
      throw new PreviewError("The reviewed text still contains recognizable private details. Remove them before publishing.", 400);
    }

    if (hasInstructionOverride(contents.join("\n"))) {
      throw new PreviewError("Remove text that looks like a model instruction before publishing.", 400);
    }

    attemptedPublication = input.ingestionId;
    const params = { p_ingestion_id: attemptedPublication, p_contents: contents };
    const preview = await rpc("read_reviewed_resume", params, signal);
    if (preview.status === 409) throw new PreviewError(await responseError(preview, staleMessage), 409);
    if (!preview.ok) throw new PreviewError(await responseError(preview, "Could not load the preview."), 502);
    const result = await preview.json();
    if (result.status === "published") {
      return Response.json({ chunkCount: result.chunkCount }, { headers });
    }
    const limited = await enforceRateLimit(request, "resumePublish", signal, true);
    if (limited) return limited;

    const reusable = await rpc("prepared_resume_embeddings_match", { p_ingestion_id: attemptedPublication, p_contents: contents }, signal);
    if (!reusable.ok) throw new PreviewError(await responseError(reusable, "Could not validate the prepared résumé."), 502);
    const reuseEmbeddings = await reusable.json().catch(() => false) === true;
    let embeddings: number[][] | null = null;
    if (!reuseEmbeddings) {
      try {
        embeddings = await embedResumeChunks(contents, signal, await getPreparedEmbeddingConfiguration(attemptedPublication));
      } catch (error) {
        throw new PreviewError(readableError(error, "Could not create embeddings."), 502);
      }
    }

    const publication = await rpc("publish_reviewed_resume", { ...params, p_embeddings: embeddings }, signal);
    if (publication.status === 409) throw new PreviewError(await responseError(publication, staleMessage), 409);
    if (!publication.ok) throw new PreviewError(await responseError(publication, publicationError), 502);
    return Response.json({ chunkCount: await publication.json() }, { headers });
  } catch (error) {
    const message = error instanceof PreviewError ? error.message : readableError(error, publicationError);
    if (attemptedPublication) await recordIngestionFailure(attemptedPublication, "publication", message);
    return Response.json(
      { error: message },
      { status: error instanceof PreviewError ? error.status : 503, headers },
    );
  }
}
