import type { NextRequest } from "next/server";
import { randomUUID } from "node:crypto";
import { requireAdmin } from "../../../../lib/admin/access";
import { getWizardReadinessDenial } from "../../../../lib/admin/wizard-request-access";
import { BodyTooLargeError, readLimitedBody } from "../../../../lib/http/body";
import { generatePortfolioDraft, generatePreparedPortfolioDraft, PortfolioDraftGenerationError } from "../../../../lib/portfolio/draft";
import { isPortfolioProfile, publishPortfolioProfile, publishPreparedResumeWithProfile, readActivePortfolioProfile } from "../../../../lib/portfolio/profile";
import { enforceRateLimit } from "../../../../lib/security/rate-limit";
import { adminErrorDetail } from "../../../../lib/admin/error-detail";

export const maxDuration = 60;
const headers = { "Cache-Control": "no-store" };
const staleMessage = "The active resume changed. Reload the editor and review the new profile.";

function fail(error: string, status: number, details: Record<string, string> = {}) {
  return Response.json({ error, ...details }, { status, headers });
}

export async function POST(request: NextRequest) {
  const denied = requireAdmin(request);
  if (denied) return denied;

  let input: { action?: unknown; ingestionId?: unknown; profile?: unknown; publicPdfApproved?: unknown } | null;
  try {
    input = JSON.parse(new TextDecoder().decode(await readLimitedBody(request, 66_000)));
  } catch (error) {
    return error instanceof BodyTooLargeError
      ? fail("The portfolio profile is too large.", 413)
      : fail("Invalid portfolio request.", 400);
  }

  const { action, ingestionId, profile, publicPdfApproved } = input ?? {};
  if ((action !== "draft" && action !== "draft_prepared" && action !== "publish" && action !== "publish_prepared") || typeof ingestionId !== "string"
    || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(ingestionId)) {
    return fail("Select a published resume to continue.", 400);
  }
  if (action === "draft_prepared" || action === "publish_prepared") {
    const notReady = await getWizardReadinessDenial();
    if (notReady) return notReady;
  }

  let draftRequestId: string | undefined;
  try {
    if (action === "draft" || action === "draft_prepared") {
      const limited = await enforceRateLimit(request, "profileDraft", undefined, true);
      if (limited) return limited;
      draftRequestId = randomUUID();
      const signal = AbortSignal.any([request.signal, AbortSignal.timeout((maxDuration - 5) * 1000)]);
      if (action === "draft_prepared") {
        const draft = await generatePreparedPortfolioDraft(ingestionId, signal, draftRequestId);
        if (!draft) return fail("The approved prepared résumé is no longer available.", 409);
        return Response.json({ draft }, { headers });
      }
      const active = await readActivePortfolioProfile();
      if (active.activeResumeId !== ingestionId) return fail(staleMessage, 409);
      const draft = await generatePortfolioDraft(ingestionId, signal, draftRequestId);
      if (!draft || (await readActivePortfolioProfile()).activeResumeId !== ingestionId) return fail(staleMessage, 409);
      return Response.json({ draft }, { headers });
    }

    if (!isPortfolioProfile(profile)) {
      return fail("Check the name, field lengths, links, and private details before publishing.", 400);
    }
    if (typeof publicPdfApproved !== "boolean") {
      return fail("Choose whether visitors may view the original CV PDF.", 400);
    }
    if (profile.portrait && !profile.portrait.startsWith(`portraits/${ingestionId}/`)) {
      return fail("Choose a portrait uploaded for the active resume.", 400);
    }
    if (Buffer.byteLength(JSON.stringify(profile)) > 64_000) return fail("The portfolio profile is too large.", 413);
    const limited = await enforceRateLimit(request, "profilePublish", undefined, true);
    if (limited) return limited;
    if (action === "publish_prepared") {
      const chunkCount = await publishPreparedResumeWithProfile(ingestionId, profile, publicPdfApproved);
      return chunkCount === "stale"
        ? fail("The prepared résumé changed or is no longer at the profile review step. Return to the last approved step and try again.", 409)
        : Response.json({ status: "published", chunkCount }, { headers });
    }
    const status = await publishPortfolioProfile(ingestionId, profile, publicPdfApproved);
    return status === "stale" ? fail(staleMessage, 409) : Response.json({ status }, { headers });
  } catch (error) {
    const fallback = action === "draft" || action === "draft_prepared"
      ? "Could not generate a draft. Check the résumé state and provider configuration, then try again."
      : "Could not publish the profile. Check the résumé state and database configuration, then try again.";
    const detail = adminErrorDetail(error, fallback);
    if (action === "draft" || action === "draft_prepared") {
      const timedOut = error instanceof Error && (error.name === "TimeoutError" || /aborted due to timeout/i.test(detail));
      const diagnostics = error instanceof PortfolioDraftGenerationError
        ? error.diagnostics
        : {
          requestId: draftRequestId ?? randomUUID(),
          code: timedOut ? "DRAFT_TIMEOUT" : "DRAFT_REQUEST_FAILED",
          ...(error instanceof Error && { errorName: error.name }),
        };
      console.error(JSON.stringify({ event: "portfolio_draft_generation_failed", ...diagnostics }));
      const message = timedOut
        ? "Draft generation timed out."
        : detail;
      const actionable = message.includes("No profile changes were made")
        ? message
        : `${message} No profile changes were made. Generate the draft again to retry, or choose another model.`;
      return fail(actionable, 503, {
        code: diagnostics.code,
        requestId: diagnostics.requestId,
        ...(error instanceof PortfolioDraftGenerationError && error.diagnostics.invalidField
          ? { invalidField: error.diagnostics.invalidField } : {}),
        ...(error instanceof PortfolioDraftGenerationError && error.diagnostics.privacyCategories?.length
          ? { privacyCategories: error.diagnostics.privacyCategories.join(", ") } : {}),
      });
    }
    return fail(detail, 503);
  }
}
