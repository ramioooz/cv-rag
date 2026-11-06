import { randomUUID } from "node:crypto";
import { BodyTooLargeError, readLimitedBody as readBody } from "../http/body";
import { UnsafeInstructionError } from "../security/untrusted-text";
import { supabaseRequest } from "../supabase/server";
import { extractResumeChunks } from "./pdf";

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

async function prepare(bytes: Uint8Array<ArrayBuffer>, filename: string, path?: string) {
  if (new TextDecoder().decode(bytes.subarray(0, 5)) !== "%PDF-") {
    throw new PreviewError("The file is not a PDF.", 415);
  }

  let preview;
  try {
    preview = await extractResumeChunks(path ? bytes : bytes.slice());
  } catch (error) {
    if (error instanceof UnsafeInstructionError) {
      throw new PreviewError("The PDF contains text that looks like a model instruction. Review the source and upload a clean PDF.", 422);
    }
    throw new PreviewError("Could not extract resume text. Use an unlocked PDF with selectable text and at most 25 pages.", 422);
  }

  const storagePath = path ?? `${randomUUID()}.pdf`;
  if (!path) {
    const upload = await supabaseRequest(`/storage/v1/object/resumes/${storagePath}`, {
      method: "POST",
      headers: { "Content-Type": "application/pdf" },
      body: bytes,
    });
    if (!upload.ok) throw new PreviewError("Could not save the PDF. Try again.", 502);
  }

  const stage = await supabaseRequest("/rest/v1/rpc/stage_redacted_resume_preview", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ p_filename: filename, p_storage_path: storagePath, p_chunks: preview.chunks }),
  });
  if (!stage.ok) throw new PreviewError("Could not save the preview. Try again.", 502);
  const { ingestionId, expectedActiveIngestionId } = await stage.json();
  return { ingestionId, expectedActiveIngestionId, ...preview };
}

export async function prepareUploadedResume(request: Request) {
  const filename = new URL(request.url).searchParams.get("filename") ?? "";
  if (!isPdfName(filename) || request.headers.get("content-type")?.split(";")[0] !== "application/pdf") {
    throw new PreviewError("Choose a PDF file.", 415);
  }
  return prepare(await readLimitedBody(request), filename);
}

export async function prepareStoredResume(path: string) {
  if (!isStoragePath(path)) throw new PreviewError("Provide a valid PDF path in the resumes bucket.", 400);
  const encoded = path.split("/").map(encodeURIComponent).join("/");
  const download = await supabaseRequest(`/storage/v1/object/authenticated/resumes/${encoded}`);
  if (!download.ok) {
    if (download.status === 404) throw new PreviewError("The PDF was not found in the resumes bucket.", 404);
    throw new PreviewError("Could not read the PDF from storage.", 502);
  }
  return prepare(await readLimitedBody(download), path.split("/").at(-1)!, path);
}

export async function previewResponse(operation: () => ReturnType<typeof prepare>) {
  const headers = { "Cache-Control": "no-store" };
  try {
    return Response.json(await operation(), { status: 201, headers });
  } catch (error) {
    const expected = error instanceof PreviewError;
    return Response.json(
      { error: expected ? error.message : "Resume preparation is unavailable. Try again." },
      { status: expected ? error.status : 503, headers },
    );
  }
}
