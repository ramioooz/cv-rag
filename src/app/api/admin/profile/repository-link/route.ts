import type { NextRequest } from "next/server";
import { requireAdmin } from "../../../../../lib/admin/access";
import { adminErrorDetail } from "../../../../../lib/admin/error-detail";
import { BodyTooLargeError, readLimitedBody } from "../../../../../lib/http/body";
import { PortfolioSettingsError, setActivePortfolioRepositoryLinkVisibility } from "../../../../../lib/portfolio/profile";
import { enforceRateLimit } from "../../../../../lib/security/rate-limit";

const headers = { "Cache-Control": "no-store" };
const idPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

function fail(error: string, status: number) {
  return Response.json({ error }, { status, headers });
}

export async function POST(request: NextRequest) {
  const denied = requireAdmin(request);
  if (denied) return denied;
  const limited = await enforceRateLimit(request, "consentUpdate", undefined, true);
  if (limited) return limited;

  let input: { ingestionId?: unknown; visible?: unknown } | null;
  try {
    input = JSON.parse(new TextDecoder().decode(await readLimitedBody(request, 4096)));
  } catch (error) {
    return error instanceof BodyTooLargeError
      ? fail("The settings request is too large.", 413)
      : fail("Invalid source repository link settings request.", 400);
  }
  if (!input || typeof input.ingestionId !== "string" || !idPattern.test(input.ingestionId)
    || typeof input.visible !== "boolean") {
    return fail("Select a published profile and choose whether to show the source repository link.", 400);
  }

  try {
    const result = await setActivePortfolioRepositoryLinkVisibility(input.ingestionId, input.visible);
    return result === "stale"
      ? fail("The active profile changed. Refresh the page and try again.", 409)
      : Response.json({ visible: input.visible }, { headers });
  } catch (error) {
    if (error instanceof PortfolioSettingsError) return fail(error.message, error.status);
    return fail(adminErrorDetail(error, "Could not save the source repository link setting."), 503);
  }
}
