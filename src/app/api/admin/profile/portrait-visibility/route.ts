import type { NextRequest } from "next/server";
import { requireAdmin } from "../../../../../lib/admin/access";
import { BodyTooLargeError, readLimitedBody } from "../../../../../lib/http/body";
import { PortfolioSettingsError, setActivePortfolioPortraitVisibility } from "../../../../../lib/portfolio/profile";
import { enforceRateLimit } from "../../../../../lib/security/rate-limit";

const headers = { "Cache-Control": "no-store" };
const idPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

function fail(error: string, status: number) {
  return Response.json({ error }, { status, headers });
}

export async function POST(request: NextRequest) {
  const denied = requireAdmin(request);
  if (denied) return denied;
  const limited = await enforceRateLimit(request, "consentUpdate");
  if (limited) return limited;

  let input: { ingestionId?: unknown; visible?: unknown } | null;
  try {
    input = JSON.parse(new TextDecoder().decode(await readLimitedBody(request, 4096)));
  } catch (error) {
    return error instanceof BodyTooLargeError ? fail("The settings request is too large.", 413) : fail("Invalid photo visibility request.", 400);
  }
  if (!input || typeof input.ingestionId !== "string" || !idPattern.test(input.ingestionId)
    || typeof input.visible !== "boolean") return fail("Select a published profile and choose its photo visibility.", 400);

  try {
    const result = await setActivePortfolioPortraitVisibility(input.ingestionId, input.visible);
    return result === "stale"
      ? fail("The active profile changed. Refresh the page and try again.", 409)
      : Response.json({ visible: input.visible }, { headers });
  } catch (error) {
    if (error instanceof PortfolioSettingsError) return fail(error.message, error.status);
    const detail = error instanceof Error ? error.message.trim()
      .replace(/Bearer\s+\S+/gi, "Bearer [redacted]")
      .replace(/(?:service[_ -]?role[_ -]?key|authorization|api[_ -]?key)\s*[:=]\s*[^\s,;]+/gi, "[redacted]")
      .replace(/[\u0000-\u001f\u007f]/g, " ").slice(0, 500) : "";
    return fail(detail || "Could not save photo visibility. Check the active profile and database configuration.", 503);
  }
}
