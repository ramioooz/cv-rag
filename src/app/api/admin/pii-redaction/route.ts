import type { NextRequest } from "next/server";
import { requireAdmin } from "../../../../lib/admin/access";
import { adminErrorDetail, adminResponseError } from "../../../../lib/admin/error-detail";
import { getPiiRedactionSettings } from "../../../../lib/resume/pii-settings";
import { readLimitedBody } from "../../../../lib/http/body";
import { supabaseRequest } from "../../../../lib/supabase/server";

const headers = { "Cache-Control": "no-store" };
const fail = (error: string, status: number) => Response.json({ error }, { status, headers });

export async function GET(request: NextRequest) {
  const denied = requireAdmin(request);
  if (denied) return denied;
  try { return Response.json(await getPiiRedactionSettings(), { headers }); }
  catch (error) { return fail(adminErrorDetail(error, "Could not load PII redaction settings."), 503); }
}

export async function PATCH(request: NextRequest) {
  const denied = requireAdmin(request);
  if (denied) return denied;
  let input: unknown;
  try { input = JSON.parse(new TextDecoder().decode(await readLimitedBody(request, 1024))); }
  catch { return fail("Send a valid PII redaction setting.", 400); }
  if (!input || typeof input !== "object" || Array.isArray(input)
    || Object.keys(input).length !== 1 || typeof (input as { enabled?: unknown }).enabled !== "boolean") {
    return fail("Choose whether PII redaction is enabled.", 400);
  }
  try {
    const response = await supabaseRequest("/rest/v1/rpc/save_pii_redaction_settings", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ p_enabled: (input as { enabled: boolean }).enabled }),
    });
    if (!response.ok) return fail(await adminResponseError(response, "Could not save PII redaction settings."), 503);
    return Response.json(await response.json(), { headers });
  } catch (error) { return fail(adminErrorDetail(error, "Could not save PII redaction settings."), 503); }
}
