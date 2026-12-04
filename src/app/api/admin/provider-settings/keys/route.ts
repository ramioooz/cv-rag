import type { NextRequest } from "next/server";
import { requireAdmin } from "../../../../../lib/admin/access";
import { adminErrorDetail } from "../../../../../lib/admin/error-detail";
import { clearProviderSecrets } from "../../../../../lib/ai/provider-secrets";
import { BodyTooLargeError, readLimitedBody } from "../../../../../lib/http/body";

const headers = { "Cache-Control": "no-store" };
const confirmationPhrase = "Confirm";

function fail(error: string, status: number) {
  return Response.json({ error }, { status, headers });
}

export async function DELETE(request: NextRequest) {
  const denied = requireAdmin(request);
  if (denied) return denied;

  let input: unknown;
  try {
    input = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(await readLimitedBody(request, 1024)));
  } catch (error) {
    return fail(error instanceof BodyTooLargeError ? "The confirmation request is too large." : "Send a valid key deletion confirmation.",
      error instanceof BodyTooLargeError ? 413 : 400);
  }
  if (!input || typeof input !== "object" || Array.isArray(input)
    || typeof (input as Record<string, unknown>).confirmation !== "string"
    || ((input as Record<string, unknown>).confirmation as string).trim().toLowerCase() !== confirmationPhrase.toLowerCase()) {
    return fail(`Type ${confirmationPhrase} to confirm provider key deletion.`, 400);
  }

  try {
    await clearProviderSecrets();
    return Response.json({ deleted: true }, { headers });
  } catch (error) {
    return fail(adminErrorDetail(error, "Could not delete the saved provider API keys."), 503);
  }
}
