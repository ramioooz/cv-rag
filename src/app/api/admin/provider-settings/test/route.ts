import type { NextRequest } from "next/server";
import { generateText } from "ai";
import { requireAdmin } from "../../../../../lib/admin/access";
import { adminErrorDetail } from "../../../../../lib/admin/error-detail";
import { BodyTooLargeError, readLimitedBody } from "../../../../../lib/http/body";
import { testEmbeddingConfiguration } from "../../../../../lib/ai/embeddings";
import {
  getChatModel, isChatModel, isChatProvider, isEmbeddingConfiguration, isEmbeddingProvider,
  type ChatProviderId, type EmbeddingConfiguration,
} from "../../../../../lib/ai/provider-registry";
import { getEmbeddingProviderApiKey, getProviderApiKey } from "../../../../../lib/ai/provider-secrets";
import { recordProviderUsageStrict } from "../../../../../lib/ai/usage-limits";
import { recordProviderTestSuccess } from "../../../../../lib/admin/provider-readiness";

const headers = { "Cache-Control": "no-store" };
function fail(message: string, status: number) { return Response.json({ error: message }, { status, headers }); }
function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function validKey(value: unknown) {
  return value === undefined || (typeof value === "string" && value.length <= 4096 && !/[\r\n]/.test(value));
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
  if (!record(input)) return fail("Send a valid provider test request.", 400);
  const kind = input.kind === undefined ? "chat" : input.kind;
  if (kind === "embedding") {
    const configuration = { provider: input.provider, model: input.model, dimensions: input.dimensions };
    if (!isEmbeddingProvider(input.provider) || !isEmbeddingConfiguration(configuration) || !validKey(input.apiKey)) {
      return fail("Choose a supported embedding provider, model, and dimension. API keys must be plain text and at most 4,096 characters.", 400);
    }
    const embeddingConfiguration = configuration as EmbeddingConfiguration;
    const suppliedKey = typeof input.apiKey === "string" ? input.apiKey.trim() : "";
    if (suppliedKey && suppliedKey.length < 16) return fail("The API key is too short.", 400);
    let secretToRedact = suppliedKey;
    try {
      const apiKey = suppliedKey || await getEmbeddingProviderApiKey(embeddingConfiguration.provider);
      secretToRedact = apiKey ?? "";
      if (!apiKey) return fail(`Add an API key for ${embeddingConfiguration.provider} embeddings before testing.`, 400);
      const tokens = await testEmbeddingConfiguration(embeddingConfiguration, apiKey);
      const recordedTokens = Number.isSafeInteger(tokens) && tokens !== null && tokens >= 0 ? tokens : 0;
      await recordProviderUsageStrict(embeddingConfiguration.provider, embeddingConfiguration.model, recordedTokens);
      try {
        await recordProviderTestSuccess("embedding", embeddingConfiguration, apiKey);
      } catch {
        return fail("Could not save provider test readiness.", 503);
      }
      return Response.json({ connected: true }, { headers });
    } catch (error) {
      const detail = adminErrorDetail(error, "Embedding provider connection test failed.");
      return fail(secretToRedact ? detail.replaceAll(secretToRedact, "[redacted]") : detail, 502);
    }
  }
  if (kind !== "chat" || !isChatProvider(input.provider) || !isChatModel(input.provider, input.model) || !validKey(input.apiKey)) {
    return fail("Select a supported provider and model. API keys must be plain text and at most 4,096 characters.", 400);
  }
  const provider = input.provider as ChatProviderId;
  const suppliedKey = typeof input.apiKey === "string" ? input.apiKey.trim() : "";
  if (suppliedKey && suppliedKey.length < 16) return fail("The API key is too short.", 400);
  let secretToRedact = suppliedKey;
  try {
    const apiKey = suppliedKey || await getProviderApiKey(provider);
    secretToRedact = apiKey ?? "";
    if (!apiKey) return fail(`Add an API key for ${provider} before testing the connection.`, 400);
    const result = await generateText({
      model: getChatModel(provider, input.model, apiKey),
      prompt: "Reply with the single word: Connected",
      maxOutputTokens: 16,
      maxRetries: 0,
      abortSignal: AbortSignal.timeout(15_000),
    });
    await recordProviderUsageStrict(provider, input.model, result.usage.inputTokens ?? null, result.usage.outputTokens ?? null);
    try {
      await recordProviderTestSuccess("chat", { provider, model: input.model }, apiKey);
    } catch {
      return fail("Could not save provider test readiness.", 503);
    }
    return Response.json({ connected: true }, { headers });
  } catch (error) {
    const detail = adminErrorDetail(error, "Provider connection test failed.");
    return fail(secretToRedact ? detail.replaceAll(secretToRedact, "[redacted]") : detail, 502);
  }
}
