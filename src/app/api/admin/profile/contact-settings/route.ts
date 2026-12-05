import type { NextRequest } from "next/server";
import { requireAdmin } from "../../../../../lib/admin/access";
import { adminErrorDetail } from "../../../../../lib/admin/error-detail";
import { BodyTooLargeError, readLimitedBody } from "../../../../../lib/http/body";
import { PortfolioSettingsError, isPortfolioContact, setActivePortfolioContactSettings } from "../../../../../lib/portfolio/profile";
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

  let input: { ingestionId?: unknown; contact?: unknown; visible?: unknown } | null;
  try {
    input = JSON.parse(new TextDecoder().decode(await readLimitedBody(request, 8192)));
  } catch (error) {
    return error instanceof BodyTooLargeError ? fail("The contact settings request is too large.", 413) : fail("Invalid public contact settings request.", 400);
  }
  if (!input || typeof input.ingestionId !== "string" || !idPattern.test(input.ingestionId)
    || typeof input.visible !== "boolean" || !isPortfolioContact(input.contact) || input.contact === undefined) {
    return fail("Enter valid public contact details and choose whether they may be shown publicly.", 400);
  }

  try {
    const result = await setActivePortfolioContactSettings(input.ingestionId, input.contact, input.visible);
    return result === "stale"
      ? fail("The active profile changed. Refresh the page and try again.", 409)
      : Response.json({ visible: input.visible }, { headers });
  } catch (error) {
    if (error instanceof PortfolioSettingsError) return fail(error.message, error.status);
    return fail(adminErrorDetail(error, "Could not save public contact settings. Check the active profile and database configuration."), 503);
  }
}
