import type { NextRequest } from "next/server";
import { generateText } from "ai";
import { requireAdmin } from "../../../../../lib/admin/access";
import { adminErrorDetail } from "../../../../../lib/admin/error-detail";
import { BodyTooLargeError, readLimitedBody } from "../../../../../lib/http/body";
import { getChatModel, isChatModel, isChatProvider, type ChatProviderId } from "../../../../../lib/ai/provider-registry";
import { getProviderApiKey } from "../../../../../lib/ai/provider-secrets";
import { recordProviderUsage } from "../../../../../lib/ai/usage-limits";

const headers = { "Cache-Control": "no-store" };
function fail(message: string, status: number) { return Response.json({ error: message }, { status, headers }); }
function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export async function POST(request: NextRequest) {
  const denied = requireAdmin(request);
  if (denied) return denied;
  let input: unknown;
  try {
    input = JSON.parse(new TextDecoder().decode(await readLimitedBody(request, 8192)));
  } catch (error) {
    return error instanceof BodyTooLargeError ? fail("Provider test request is too large.", 413) : fail("Send a valid provider test request.", 400);
  }
  if (!record(input) || !isChatProvider(input.provider) || !isChatModel(input.provider, input.model)
      || (input.apiKey !== undefined && (typeof input.apiKey !== "string" || input.apiKey.length > 4096 || /[\r\n]/.test(input.apiKey)))) {
    return fail("Select a supported provider and model. API keys must be plain text and at most 4,096 characters.", 400);
  }
  const provider = input.provider as ChatProviderId;
  let secretToRedact = typeof input.apiKey === "string" ? input.apiKey.trim() : "";
  try {
    const apiKey = typeof input.apiKey === "string" && input.apiKey.trim()
      ? input.apiKey.trim() : await getProviderApiKey(provider);
    secretToRedact = apiKey ?? "";
    if (!apiKey) return fail(`Add an API key for ${provider} before testing the connection.`, 400);
    const result = await generateText({
      model: getChatModel(provider, input.model, apiKey),
      prompt: "Reply with the single word: Connected",
      maxOutputTokens: 8,
      maxRetries: 0,
      abortSignal: AbortSignal.timeout(15_000),
    });
    await recordProviderUsage(provider, input.model, result.usage.inputTokens ?? 0, result.usage.outputTokens ?? 0);
    return Response.json({ connected: true }, { headers });
  } catch (error) {
    const detail = adminErrorDetail(error, "Provider connection test failed.");
    return fail(secretToRedact ? detail.replaceAll(secretToRedact, "[redacted]") : detail, 502);
  }
}
