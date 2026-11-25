import type { NextRequest } from "next/server";
import { requireAdmin } from "../../../../lib/admin/access";
import { adminErrorDetail } from "../../../../lib/admin/error-detail";
import { BodyTooLargeError, readLimitedBody } from "../../../../lib/http/body";
import { chatModels, isChatModel, isChatProvider, type ChatProviderId } from "../../../../lib/ai/provider-registry";
import { getPublicProviderSettings, saveProviderSettings } from "../../../../lib/ai/provider-settings";
import { saveProviderSecret } from "../../../../lib/ai/provider-secrets";

const headers = { "Cache-Control": "no-store" };
function fail(message: string, status: number) { return Response.json({ error: message }, { status, headers }); }
function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export async function GET(request: NextRequest) {
  const denied = requireAdmin(request);
  if (denied) return denied;
  try {
    return Response.json({ ...(await getPublicProviderSettings()), models: chatModels }, { headers });
  } catch (error) {
    return fail(adminErrorDetail(error, "Could not read provider settings."), 503);
  }
}

export async function PATCH(request: NextRequest) {
  const denied = requireAdmin(request);
  if (denied) return denied;
  let input: unknown;
  try {
    input = JSON.parse(new TextDecoder().decode(await readLimitedBody(request, 8192)));
  } catch (error) {
    return error instanceof BodyTooLargeError ? fail("Provider settings request is too large.", 413) : fail("Send a valid provider settings object.", 400);
  }
  if (!record(input) || !isChatProvider(input.provider) || !isChatModel(input.provider, input.model)
      || (input.apiKey !== undefined && (typeof input.apiKey !== "string" || input.apiKey.length > 4096 || /[\r\n]/.test(input.apiKey)))
      || (input.embeddingApiKey !== undefined && (typeof input.embeddingApiKey !== "string" || input.embeddingApiKey.length > 4096 || /[\r\n]/.test(input.embeddingApiKey)))) {
    return fail("Select a supported chat provider and model. API keys must be plain text and at most 4,096 characters.", 400);
  }
  const apiKey = typeof input.apiKey === "string" ? input.apiKey.trim() : undefined;
  const embeddingApiKey = typeof input.embeddingApiKey === "string" ? input.embeddingApiKey.trim() : undefined;
  if ([apiKey, embeddingApiKey].some(key => key !== undefined && key.length > 0 && key.length < 16)) return fail("The API key is too short.", 400);
  try {
    if (embeddingApiKey && input.provider !== "google") await saveProviderSecret("google", embeddingApiKey);
    await saveProviderSettings({ provider: input.provider as ChatProviderId, model: input.model }, apiKey || undefined);
    return Response.json({ saved: true }, { headers });
  } catch (error) {
    const detail = adminErrorDetail(error, "Could not save provider settings.");
    return fail([apiKey, embeddingApiKey].filter((key): key is string => Boolean(key)).reduce((text, key) => text.replaceAll(key, "[redacted]"), detail), 503);
  }
}
