import type { NextRequest } from "next/server";
import { requireAdmin } from "../../../../lib/admin/access";
import { adminErrorDetail } from "../../../../lib/admin/error-detail";
import { readChatContactSettings, saveChatContactSettings } from "../../../../lib/chat/contact-settings";
import { readLimitedBody } from "../../../../lib/http/body";

const headers = { "Cache-Control": "no-store" };
const fail = (error: string, status: number) => Response.json({ error }, { status, headers });

export async function GET(request: NextRequest) {
  const denied = requireAdmin(request);
  if (denied) return denied;
  try { return Response.json(await readChatContactSettings(), { headers }); }
  catch (error) { return fail(adminErrorDetail(error, "Could not load chat contact settings."), 503); }
}

export async function PATCH(request: NextRequest) {
  const denied = requireAdmin(request);
  if (denied) return denied;
  let input: unknown;
  try { input = JSON.parse(new TextDecoder().decode(await readLimitedBody(request, 1024))); }
  catch { return fail("Send a valid chat contact setting.", 400); }
  if (!input || typeof input !== "object" || Array.isArray(input)
    || Object.keys(input).length !== 1 || typeof (input as { enabled?: unknown }).enabled !== "boolean") {
    return fail("Choose whether chat redacts contact details.", 400);
  }
  try {
    return Response.json(await saveChatContactSettings((input as { enabled: boolean }).enabled), { headers });
  } catch (error) { return fail(adminErrorDetail(error, "Could not save chat contact settings."), 503); }
}
