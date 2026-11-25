import type { NextRequest } from "next/server";
import { requireAdmin } from "../../../../lib/admin/access";
import { BodyTooLargeError, readLimitedBody } from "../../../../lib/http/body";
import { supabaseRequest } from "../../../../lib/supabase/server";
import { adminErrorDetail } from "../../../../lib/admin/error-detail";

export const maxDuration = 60;

const headers = { "Cache-Control": "no-store" };
const confirmationPhrase = "Confirm";
const buckets = ["resumes", "files"] as const;
const pageSize = 100;
const deleteBatchSize = 100;

class ResetError extends Error {
  constructor(message: string, readonly status = 503, readonly retryable = false) {
    super(message);
  }
}

function readableError(value: unknown, fallback: string) {
  if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    for (const key of ["message", "error", "details", "hint"]) {
      const message = record[key];
      if (typeof message === "string" && message.trim()) {
        return adminErrorDetail(message, fallback);
      }
    }
  }
  return fallback;
}

async function responseError(response: Response, fallback: string) {
  const body = await response.text().catch(() => "");
  if (!body.trim()) return `HTTP ${response.status}: ${fallback}`;

  let payload: unknown;
  try {
    payload = JSON.parse(body);
  } catch {
    // Avoid returning an HTML error page or an unbounded upstream response to the UI.
    const isHtml = /^\s*(?:<!doctype\s+html|<html)/i.test(body);
    return isHtml
      ? `HTTP ${response.status}: ${fallback}`
      : `HTTP ${response.status}: ${adminErrorDetail(body, fallback)}`;
  }
  return `HTTP ${response.status}: ${readableError(payload, fallback)}`;
}

async function listBucketObjects(bucket: typeof buckets[number], signal: AbortSignal) {
  const paths: string[] = [];
  const prefixes = [""];

  while (prefixes.length) {
    const prefix = prefixes.shift()!;
    for (let offset = 0; ; offset += pageSize) {
      const response = await supabaseRequest(`/storage/v1/object/list/${bucket}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prefix, limit: pageSize, offset, sortBy: { column: "name", order: "asc" } }),
        signal,
      });
      if (!response.ok) {
        throw new ResetError(`Could not list stored files in the ${bucket} bucket: ${await responseError(response, "Storage returned an error.")}`, 503, true);
      }
      const entries = await response.json().catch(() => null);
      if (!Array.isArray(entries)) throw new ResetError(`Storage returned an invalid file list for the ${bucket} bucket.`, 503, true);

      for (const entry of entries) {
        if (!entry || typeof entry.name !== "string" || !entry.name
          || entry.name === "." || entry.name === ".." || entry.name.includes("/") || entry.name.includes("\\")) {
          throw new ResetError(`Storage returned an invalid path in the ${bucket} bucket.`, 503, true);
        }
        if (entry.id === null) prefixes.push(`${prefix}${entry.name}/`);
        else if (typeof entry.id === "string") paths.push(`${prefix}${entry.name}`);
        else throw new ResetError(`Storage returned an invalid object in the ${bucket} bucket.`, 503, true);
      }
      if (entries.length < pageSize) break;
    }
  }

  return paths;
}

async function removeBucketObjects(bucket: typeof buckets[number], paths: string[], signal: AbortSignal) {
  for (let start = 0; start < paths.length; start += deleteBatchSize) {
    const response = await supabaseRequest(`/storage/v1/object/${bucket}`, {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ prefixes: paths.slice(start, start + deleteBatchSize) }),
      signal,
    });
    if (!response.ok) {
      throw new ResetError(`Could not remove stored files in the ${bucket} bucket: ${await responseError(response, "Storage returned an error.")}`, 503, true);
    }
  }
}

export async function POST(request: NextRequest) {
  const denied = requireAdmin(request);
  if (denied) return denied;

  let input: { confirmation?: unknown } | null;
  try {
    input = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(await readLimitedBody(request, 1024)));
  } catch (error) {
    return Response.json({ error: error instanceof BodyTooLargeError ? "The confirmation request is too large." : "Invalid reset request." }, {
      status: error instanceof BodyTooLargeError ? 413 : 400,
      headers,
    });
  }
  if (typeof input?.confirmation !== "string" || input.confirmation.trim().toLowerCase() !== confirmationPhrase.toLowerCase()) {
    return Response.json({ error: `Type ${confirmationPhrase} to confirm this reset.` }, { status: 400, headers });
  }

  const signal = AbortSignal.timeout(50_000);
  let step = "listing stored files";
  try {
    const files = new Map<typeof buckets[number], string[]>();
    for (const bucket of buckets) {
      step = `listing stored files in the ${bucket} bucket`;
      files.set(bucket, await listBucketObjects(bucket, signal));
    }

    step = "clearing résumé records in the database";
    const reset = await supabaseRequest("/rest/v1/rpc/reset_portfolio_data", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
      signal,
    });
    if (!reset.ok) {
      throw new ResetError(`Database cleanup failed: ${await responseError(reset, "Database returned an error.")} Stored file cleanup was not started. Retry the reset; it is safe to repeat.`, 503, true);
    }
    const result = await reset.json().catch(() => null);
    if (!result || typeof result !== "object" || Array.isArray(result)) {
      throw new ResetError("The database reset completed but returned an invalid result. Refresh to check the current state.", 503, true);
    }
    try {
      for (const bucket of buckets) {
        step = `removing stored files from the ${bucket} bucket`;
        await removeBucketObjects(bucket, files.get(bucket)!, signal);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : "Storage returned an error.";
      throw new ResetError(`Database records were cleared, but some stored files may remain: ${message} Retry the reset; it is safe to repeat.`, 503, true);
    }
    return Response.json({ ...result, deletedStorageObjects: [...files.values()].reduce((total, paths) => total + paths.length, 0) }, { headers });
  } catch (error) {
    const message = error instanceof ResetError
      ? error.message
      : `Portfolio reset failed while ${step}: ${adminErrorDetail(error, "No additional error details were returned.")}`;
    return Response.json({ error: message, retryable: !(error instanceof ResetError) || error.retryable }, {
      status: error instanceof ResetError ? error.status : 503,
      headers,
    });
  }
}
