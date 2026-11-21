import { readResumeReplacement } from "../../../../../lib/resume/replacement";
import { randomUUID } from "node:crypto";
import type { NextRequest } from "next/server";
import sharp from "sharp";
import { requireAdmin } from "../../../../../lib/admin/access";
import { BodyTooLargeError, readLimitedBody } from "../../../../../lib/http/body";
import { isPortraitPath, readActivePortfolioProfile } from "../../../../../lib/portfolio/profile";
import { supabaseRequest } from "../../../../../lib/supabase/server";
import { enforceRateLimit } from "../../../../../lib/security/rate-limit";

export const runtime = "nodejs";
export const maxDuration = 30;
const headers = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };
const imageTypes = new Map([["image/jpeg", "jpeg"], ["image/png", "png"], ["image/webp", "webp"]]);

function fail(error: string, status: number) {
  return Response.json({ error }, { status, headers });
}

async function eligible(ingestionId: string) {
  const active = await readActivePortfolioProfile();
  if (active.activeResumeId === ingestionId) return true;
  try { return (await readResumeReplacement(ingestionId, AbortSignal.timeout(5000))).status === "draft"; }
  catch { return false; }
}

export async function POST(request: NextRequest) {
  const denied = requireAdmin(request);
  if (denied) return denied;
  const ingestionId = request.nextUrl.searchParams.get("ingestionId");
  if (!ingestionId || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(ingestionId)) {
    return fail("Select a published resume before uploading a portrait.", 400);
  }
  const expectedFormat = imageTypes.get(request.headers.get("content-type")?.split(";")[0] ?? "");
  if (!expectedFormat) return fail("Choose a JPEG, PNG, or WebP image.", 415);
  const limited = await enforceRateLimit(request, "portraitUpload");
  if (limited) return limited;

  try {
    if (!await eligible(ingestionId)) return fail("The active resume changed. Refresh the page.", 409);
    const bytes = await readLimitedBody(request, 4 * 1024 * 1024);
    let image: Uint8Array<ArrayBuffer>;
    try {
      const input = sharp(bytes, { limitInputPixels: 16_777_216, failOn: "warning" });
      const metadata = await input.metadata();
      if (metadata.format !== expectedFormat || (metadata.pages ?? 1) > 1) {
        return fail("Choose a single JPEG, PNG, or WebP image matching its file type.", 422);
      }
      image = new Uint8Array(await input.rotate()
        .resize({ width: 1024, height: 1024, fit: "inside", withoutEnlargement: true })
        .flatten({ background: "#ffffff" }).jpeg({ quality: 85 }).timeout({ seconds: 5 }).toBuffer());
    } catch {
      return fail("Could not read the image. Choose a valid image of at most 16 megapixels.", 422);
    }
    if (!await eligible(ingestionId)) return fail("The resume or replacement changed. Reload the review.", 409);
    const portrait = `portraits/${ingestionId}/${randomUUID()}.jpg`;
    const result = await supabaseRequest(`/storage/v1/object/files/${portrait}`, {
      method: "POST",
      headers: { "Content-Type": "image/jpeg" },
      body: image,
    });
    if (!result.ok) return fail("Could not save the portrait. Try again.", 503);
    return Response.json({ portrait }, { status: 201, headers });
  } catch (error) {
    return error instanceof BodyTooLargeError
      ? fail("Choose an image of at most 4 MiB.", 413)
      : fail("Portrait upload is temporarily unavailable. Try again.", 503);
  }
}

export async function GET(request: NextRequest) {
  const denied = requireAdmin(request);
  if (denied) return denied;
  const path = request.nextUrl.searchParams.get("path");
  if (!isPortraitPath(path)) return fail("Portrait not found.", 404);
  const limited = await enforceRateLimit(request, "portraitPreview");
  if (limited) return limited;
  try {
    const ingestionId = path.split("/")[1];
    if (!await eligible(ingestionId)) {
      return fail("Portrait not found.", 404);
    }
    const result = await supabaseRequest(`/storage/v1/object/authenticated/files/${path}`);
    if (!result.ok) return fail("Portrait could not be loaded.", result.status === 404 ? 404 : 503);
    return new Response(result.body, { headers: { ...headers, "Content-Type": "image/jpeg" } });
  } catch {
    return fail("Portrait preview is temporarily unavailable.", 503);
  }
}
