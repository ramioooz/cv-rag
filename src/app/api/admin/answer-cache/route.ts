import type { NextRequest } from "next/server";
import { requireAdmin } from "../../../../lib/admin/access";
import { readLimitedBody, BodyTooLargeError } from "../../../../lib/http/body";
import { readAnswerCacheEnabled } from "../../../../lib/chat/answer-cache-settings";
import { supabaseRequest } from "../../../../lib/supabase/server";

const headers = { "Cache-Control": "no-store" };
const fail = (error: string, status: number) => Response.json({ error }, { status, headers });

export async function GET(request: NextRequest) {
  const denied = requireAdmin(request);
  if (denied) return denied;
  try { return Response.json({ enabled: await readAnswerCacheEnabled() }, { headers }); }
  catch { return fail("Could not load answer cache settings.", 503); }
}

export async function PATCH(request: NextRequest) {
  const denied = requireAdmin(request);
  if (denied) return denied;
  let input: unknown;
  try { input = JSON.parse(new TextDecoder().decode(await readLimitedBody(request, 1024))); }
  catch (error) { return fail("Send a valid cache setting.", error instanceof BodyTooLargeError ? 413 : 400); }
  if (!input || typeof input !== "object" || Array.isArray(input)
      || Object.keys(input).length !== 1 || !("enabled" in input) || typeof input.enabled !== "boolean") {
    return fail("Choose whether answer caching is enabled.", 400);
  }
  try {
    const response = await supabaseRequest("/rest/v1/answer_cache_settings?on_conflict=id", {
      method: "POST",
      headers: { "Content-Type": "application/json", Prefer: "resolution=merge-duplicates,return=minimal" },
      body: JSON.stringify({ id: true, enabled: input.enabled }),
    });
    if (!response.ok) return fail("Could not save answer cache settings.", 503);
    return Response.json({ enabled: input.enabled }, { headers });
  } catch { return fail("Could not save answer cache settings.", 503); }
}
