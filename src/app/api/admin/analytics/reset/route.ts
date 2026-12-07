import type { NextRequest } from "next/server";
import { requireAdmin } from "../../../../../lib/admin/access";
import { adminErrorDetail, adminResponseError } from "../../../../../lib/admin/error-detail";
import { BodyTooLargeError, readLimitedBody } from "../../../../../lib/http/body";
import { supabaseRequest } from "../../../../../lib/supabase/server";

const headers = { "Cache-Control": "no-store" };
const confirmationPhrase = "confirm";

function fail(error: string, status: number) {
  return Response.json({ error }, { status, headers });
}

export async function POST(request: NextRequest) {
  const denied = requireAdmin(request);
  if (denied) return denied;

  let input: unknown;
  try {
    input = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(await readLimitedBody(request, 1024)));
  } catch (error) {
    return fail(error instanceof BodyTooLargeError ? "The reset confirmation is too large." : "Invalid analytics reset request.",
      error instanceof BodyTooLargeError ? 413 : 400);
  }
  if (!input || typeof input !== "object" || Array.isArray(input)
    || !("confirmation" in input) || typeof input.confirmation !== "string"
    || input.confirmation.trim().toLowerCase() !== confirmationPhrase) {
    return fail(`Type ${confirmationPhrase} to confirm the analytics reset.`, 400);
  }

  try {
    const response = await supabaseRequest("/rest/v1/rpc/reset_portfolio_analytics", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) return fail(await adminResponseError(response, "Could not reset analytics data."), 503);
    const result: unknown = await response.json();
    if (!result || typeof result !== "object" || Array.isArray(result)
      || !("deletedCount" in result) || typeof result.deletedCount !== "number"
      || !Number.isSafeInteger(result.deletedCount) || result.deletedCount < 0) {
      return fail("The analytics reset response was invalid.", 503);
    }
    return Response.json({ deletedCount: result.deletedCount }, { headers });
  } catch (error) {
    return fail(adminErrorDetail(error, "Could not reset analytics data."), 503);
  }
}
