import { randomUUID } from "node:crypto";
import { BodyTooLargeError, readLimitedBody as readBody } from "../http/body";
import { UnsafeInstructionError } from "../security/untrusted-text";
import { supabaseRequest } from "../supabase/server";
import { extractResumeChunks } from "./pdf";
import { adminErrorDetail, adminResponseError } from "../admin/error-detail";
import { getEffectivePiiRedaction } from "./pii-settings";

const maxPdfBytes = 4 * 1024 * 1024;

export class PreviewError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

export async function readLimitedBody(source: Request | Response, limit = maxPdfBytes) {
  try {
    return await readBody(source, limit);
  } catch (error) {
    if (error instanceof BodyTooLargeError) {
      throw new PreviewError("The file or request exceeds the size limit.", 413);
    }
    throw error;
  }
}

function isPdfName(filename: string) {
  return filename.length <= 200 && !/[/\\\p{C}]/u.test(filename) && /\.pdf$/i.test(filename);
}

function isStoragePath(path: string) {
  return path.length <= 512 && /\.pdf$/i.test(path)
    && path.split("/").every((part) => /^[a-z0-9][a-z0-9._ -]*$/i.test(part));
}

export async function recordIngestionFailure(
  ingestionId: string, phase: "preparation" | "publication", summary: string,
) {
  try {
    await supabaseRequest("/rest/v1/rpc/record_resume_ingestion_failure", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ p_ingestion_id: ingestionId, p_phase: phase, p_error_summary: summary }),
      signal: AbortSignal.timeout(3000),
    });
  } catch {
    // Preserve the original outcome if storage is temporarily unreachable.
  }
}

async function prepare(load: () => Promise<Uint8Array<ArrayBuffer>>, filename: string, path?: string) {
  const ingestionId = randomUUID();
  const storagePath = path ?? `${ingestionId}.pdf`;
  try {
    const attempt = await supabaseRequest("/rest/v1/ingestion_attempts", {
      method: "POST",
      headers: { "Content-Type": "application/json", Prefer: "return=minimal" },
      body: JSON.stringify({ id: ingestionId, filename, storage_path: storagePath }),
    });
    if (!attempt.ok) throw new PreviewError(await adminResponseError(attempt, "Could not start résumé preparation."), 502);

    const bytes = await load();
    if (!path) {
      const upload = await supabaseRequest(`/storage/v1/object/resumes/${storagePath}`, {
        method: "POST",
        headers: { "Content-Type": "application/pdf" },
        body: bytes,
      });
      if (!upload.ok) throw new PreviewError(await adminResponseError(upload, "Could not save the PDF."), 502);
    }
    const preview = await extract(bytes, await getEffectivePiiRedaction());
    return await completePreview(ingestionId, preview);
  } catch (error) {
    const summary = error instanceof PreviewError && error.status < 500 ? error.message : "Résumé preparation failed.";
    await recordIngestionFailure(ingestionId, "preparation", summary);
    throw error;
  }
}

async function extract(bytes: Uint8Array<ArrayBuffer>, redactPii: boolean) {
  if (new TextDecoder().decode(bytes.subarray(0, 5)) !== "%PDF-") throw new PreviewError("The file is not a PDF.", 415);
  try { return { ...(await extractResumeChunks(bytes.slice(), { redactPii })), piiRedactionEnabled: redactPii }; }
  catch (error) {
    if (error instanceof UnsafeInstructionError) throw new PreviewError("The PDF contains text that looks like a model instruction. Review the source and upload a clean PDF.", 422);
    throw new PreviewError(`Could not extract résumé text: ${adminErrorDetail(error, "Use an unlocked PDF with selectable text and at most 25 pages.")}`, 422);
  }
}

async function completePreview(ingestionId: string, preview: Awaited<ReturnType<typeof extract>>) {
    const stage = await supabaseRequest("/rest/v1/rpc/complete_resume_preparation", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ p_ingestion_id: ingestionId, p_chunks: preview.chunks, p_pii_redaction_enabled: preview.piiRedactionEnabled }),
    });
    if (!stage.ok) throw new PreviewError(await adminResponseError(stage, "Could not save the preview."), 502);
    const { expectedActiveIngestionId } = await stage.json();
    return { ingestionId, expectedActiveIngestionId, ...preview };
}

export async function prepareUploadedResume(request: Request) {
  const filename = new URL(request.url).searchParams.get("filename") ?? "";
  if (!isPdfName(filename) || request.headers.get("content-type")?.split(";")[0] !== "application/pdf") {
    throw new PreviewError("Choose a PDF file.", 415);
  }
  const bytes = await readLimitedBody(request);
  return prepare(async () => bytes, filename);
}

export async function prepareStoredResume(path: string) {
  if (!isStoragePath(path)) throw new PreviewError("Provide a valid PDF path in the resumes bucket.", 400);
  const filename = path.split("/").at(-1)!;
  return prepare(async () => {
    const encoded = path.split("/").map(encodeURIComponent).join("/");
    const download = await supabaseRequest(`/storage/v1/object/authenticated/resumes/${encoded}`);
    if (!download.ok) {
      if (download.status === 404) throw new PreviewError("The PDF was not found in the resumes bucket.", 404);
      throw new PreviewError(await adminResponseError(download, "Could not read the PDF from storage."), 502);
    }
    return readLimitedBody(download);
  }, filename, path);
}

export async function stageUploadedResume(request: Request) {
  const filename = new URL(request.url).searchParams.get("filename") ?? "";
  if (!isPdfName(filename) || request.headers.get("content-type")?.split(";")[0] !== "application/pdf") throw new PreviewError("Choose a PDF file.", 415);
  const bytes = await readLimitedBody(request);
  if (new TextDecoder().decode(bytes.subarray(0, 5)) !== "%PDF-") throw new PreviewError("The file is not a PDF.", 415);
  const ingestionId = randomUUID();
  const storagePath = `${ingestionId}.pdf`;
  const attempt = await supabaseRequest("/rest/v1/ingestion_attempts", {
    method: "POST", headers: { "Content-Type": "application/json", Prefer: "return=minimal" },
    body: JSON.stringify({ id: ingestionId, filename, storage_path: storagePath }),
  });
  if (!attempt.ok) throw new PreviewError(await adminResponseError(attempt, "Could not stage the résumé PDF."), 502);
  const upload = await supabaseRequest(`/storage/v1/object/resumes/${storagePath}`, {
    method: "POST", headers: { "Content-Type": "application/pdf" }, body: bytes,
  });
  if (!upload.ok) {
    await recordIngestionFailure(ingestionId, "preparation", "Could not save the PDF.");
    throw new PreviewError(await adminResponseError(upload, "Could not save the PDF."), 502);
  }
  return { ingestionId, filename, storagePath };
}

export async function prepareStagedResume(ingestionId: string) {
  if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(ingestionId)) throw new PreviewError("Select a valid staged résumé.", 400);
  const response = await supabaseRequest(`/rest/v1/ingestion_attempts?id=eq.${ingestionId}&select=filename,storage_path,status`);
  if (!response.ok) throw new PreviewError(await adminResponseError(response, "Could not load the staged résumé."), 502);
  const [attempt] = await response.json();
  if (!attempt || attempt.status !== "processing" || !isPdfName(attempt.filename) || !isStoragePath(attempt.storage_path)) {
    throw new PreviewError("The staged résumé is unavailable. Upload it again.", 409);
  }
  try {
    const encoded = attempt.storage_path.split("/").map(encodeURIComponent).join("/");
    const download = await supabaseRequest(`/storage/v1/object/authenticated/resumes/${encoded}`);
    if (!download.ok) throw new PreviewError(await adminResponseError(download, "Could not read the staged PDF."), 502);
    const preview = await extract(await readLimitedBody(download), await getEffectivePiiRedaction());
    return await completePreview(ingestionId, preview);
  } catch (error) {
    const summary = error instanceof PreviewError && error.status < 500 ? error.message : "Résumé preparation failed.";
    await recordIngestionFailure(ingestionId, "preparation", summary);
    throw error;
  }
}

export async function previewResponse<T>(operation: () => Promise<T>) {
  const headers = { "Cache-Control": "no-store" };
  try {
    return Response.json(await operation(), { status: 201, headers });
  } catch (error) {
    const expected = error instanceof PreviewError;
    return Response.json(
      { error: expected ? error.message : adminErrorDetail(error, "Résumé preparation failed.") },
      { status: expected ? error.status : 503, headers },
    );
  }
}
