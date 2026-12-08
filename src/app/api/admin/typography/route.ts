import type { NextRequest } from "next/server";
import { revalidatePath, revalidateTag } from "next/cache";
import { requireAdmin } from "../../../../lib/admin/access";
import { BodyTooLargeError, readLimitedBody } from "../../../../lib/http/body";
import { supabaseRequest } from "../../../../lib/supabase/server";
import { isTypographyPreset } from "../../../../lib/typography/presets";
import { readTypography, typographyTag } from "../../../../lib/typography/server";

const headers = { "Cache-Control": "no-store" };
function fail(error: string, status: number) {
  return Response.json({ error }, { status, headers });
}
export async function GET(request: NextRequest) {
  const denied = requireAdmin(request);
  if (denied) return denied;
  try {
    return Response.json({ preset: await readTypography() }, { headers });
  } catch {
    return fail("Could not load typography settings. Try again.", 503);
  }
}
export async function PATCH(request: NextRequest) {
  const denied = requireAdmin(request);
  if (denied) return denied;
  let input: unknown;
  try {
    input = JSON.parse(new TextDecoder().decode(await readLimitedBody(request, 1024)));
  } catch (error) {
    return fail("Send a valid typography preset.", error instanceof BodyTooLargeError ? 413 : 400);
  }
  if (!input || typeof input !== "object" || Array.isArray(input)
    || Object.keys(input).length !== 1 || !("preset" in input) || !isTypographyPreset(input.preset)) {
    return fail("Choose one of the available typography styles.", 400);
  }
  try {
    const response = await supabaseRequest("/rest/v1/site_typography_settings?on_conflict=id", {
      method: "POST",
      headers: { "Content-Type": "application/json", Prefer: "resolution=merge-duplicates,return=minimal" },
      body: JSON.stringify({ id: true, preset: input.preset }),
    });
    if (!response.ok) return fail("Could not save typography settings. Try again.", 503);
    revalidateTag(typographyTag, { expire: 0 });
    revalidatePath("/", "layout");
    return Response.json({ preset: input.preset }, { headers });
  } catch {
    return fail("Could not save typography settings. Try again.", 503);
  }
}
