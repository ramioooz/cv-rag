import { readResumeReplacement } from "../../../../lib/resume/replacement";
import type { NextRequest } from "next/server";
import { requireAdmin } from "../../../../lib/admin/access";
import { BodyTooLargeError, readLimitedBody } from "../../../../lib/http/body";
import { generatePortfolioDraft } from "../../../../lib/portfolio/draft";
import { isPortfolioProfile, publishPortfolioProfile, readActivePortfolioProfile } from "../../../../lib/portfolio/profile";
import { enforceRateLimit } from "../../../../lib/security/rate-limit";

export const maxDuration = 30;
const headers = { "Cache-Control": "no-store" };
const staleMessage = "The active resume changed. Reload the editor and review the new profile.";

function fail(error: string, status: number) {
  return Response.json({ error }, { status, headers });
}

export async function POST(request: NextRequest) {
  const denied = requireAdmin(request);
  if (denied) return denied;

  let input: { action?: unknown; ingestionId?: unknown; profile?: unknown; contactApproved?: unknown; revision?: unknown } | null;
  try {
    input = JSON.parse(new TextDecoder().decode(await readLimitedBody(request, 66_000)));
  } catch (error) {
    return error instanceof BodyTooLargeError
      ? fail("The portfolio profile is too large.", 413)
      : fail("Invalid portfolio request.", 400);
  }

  const { action, ingestionId, profile, contactApproved, revision } = input ?? {};
  if ((action !== "draft" && action !== "publish") || typeof ingestionId !== "string"
    || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(ingestionId)) {
    return fail("Select a published resume to continue.", 400);
  }

  try {
    if (action === "draft") {
      const limited = await enforceRateLimit(request, "profileDraft");
      if (limited) return limited;
      const signal = AbortSignal.any([request.signal, AbortSignal.timeout(25_000)]);
      if (revision !== undefined) {
        if (typeof revision !== "number" || !Number.isSafeInteger(revision) || revision < 0) return fail("Save the candidate review first.", 400);
        const before = await readResumeReplacement(ingestionId, signal);
        if (before.status !== "draft" || before.workflowStage !== "chunks_approved" || before.revision !== revision) return fail("Approve the candidate chunks before generating a profile draft.", 409);
        const draft = await generatePortfolioDraft(ingestionId, signal, "prepared");
        const after = await readResumeReplacement(ingestionId, signal);
        if (!draft || after.status !== "draft" || after.workflowStage !== "chunks_approved" || after.revision !== before.revision || after.reviewHash !== before.reviewHash) return fail(staleMessage, 409);
        return Response.json({ draft }, { headers });
      }
      const active = await readActivePortfolioProfile();
      if (active.activeResumeId !== ingestionId) return fail(staleMessage, 409);
      const draft = await generatePortfolioDraft(ingestionId, signal);
      if (!draft || (await readActivePortfolioProfile()).activeResumeId !== ingestionId) {
        return fail(staleMessage, 409);
      }
      return Response.json({ draft }, { headers });
    }

    if (!isPortfolioProfile(profile)) {
      return fail("Check the name, field lengths, links, and private details before publishing.", 400);
    }
    if (profile.portrait && !profile.portrait.startsWith(`portraits/${ingestionId}/`)) {
      return fail("Choose a portrait uploaded for the active resume.", 400);
    }
    if (profile.contact && contactApproved !== true) {
      return fail("Confirm that the contact details may be shown publicly.", 400);
    }
    if (Buffer.byteLength(JSON.stringify(profile)) > 64_000) return fail("The portfolio profile is too large.", 413);
    const limited = await enforceRateLimit(request, "profilePublish");
    if (limited) return limited;
    const status = await publishPortfolioProfile(ingestionId, profile);
    return status === "stale" ? fail(staleMessage, 409) : Response.json({ status }, { headers });
  } catch {
    return fail(action === "draft" ? "Could not generate a draft. Try again or fill in the fields yourself."
      : "Could not publish the profile. Try again.", 503);
  }
}
