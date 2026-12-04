import type { NextRequest } from "next/server";
import { requireAdmin } from "../../../../lib/admin/access";
import { adminErrorDetail } from "../../../../lib/admin/error-detail";
import { BodyTooLargeError, readLimitedBody } from "../../../../lib/http/body";
import {
  chatModels, embeddingModels, isChatModel, isChatProvider, isEmbeddingConfiguration, isEmbeddingProvider,
  type ChatProviderId, type EmbeddingConfiguration,
} from "../../../../lib/ai/provider-registry";
import { getPublicProviderSettings, saveEmbeddingSettings, saveProviderSettings } from "../../../../lib/ai/provider-settings";
import { getEmbeddingProviderApiKey, getProviderApiKey, saveEmbeddingProviderSecret, saveProviderSecret } from "../../../../lib/ai/provider-secrets";
import { hasProviderTestSuccess } from "../../../../lib/admin/provider-readiness";

const headers = { "Cache-Control": "no-store" };
function fail(message: string, status: number) { return Response.json({ error: message }, { status, headers }); }
function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function validKey(value: unknown) {
  return value === undefined || (typeof value === "string" && value.length <= 4096 && !/[\r\n]/.test(value));
}

export async function GET(request: NextRequest) {
  const denied = requireAdmin(request);
  if (denied) return denied;
  try {
    return Response.json({ ...(await getPublicProviderSettings()), models: chatModels, embeddingModels }, { headers });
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
  if (!record(input)) return fail("Send a valid provider settings object.", 400);

  const chatRequested = input.provider !== undefined || input.model !== undefined || input.apiKey !== undefined;
  const embeddingRequested = input.embeddingProvider !== undefined || input.embeddingModel !== undefined
    || input.embeddingDimensions !== undefined || input.embeddingApiKey !== undefined;
  const chatValid = !chatRequested || (isChatProvider(input.provider) && isChatModel(input.provider, input.model) && validKey(input.apiKey));
  const embeddingConfiguration = {
    provider: input.embeddingProvider, model: input.embeddingModel, dimensions: input.embeddingDimensions,
  };
  const embeddingValid = !embeddingRequested || (isEmbeddingProvider(input.embeddingProvider)
    && isEmbeddingConfiguration(embeddingConfiguration) && validKey(input.embeddingApiKey));
  if ((!chatRequested && !embeddingRequested) || !chatValid || !embeddingValid) {
    return fail("Choose supported provider, model, and dimensions. API keys must be plain text and at most 4,096 characters.", 400);
  }

  const chatApiKey = typeof input.apiKey === "string" ? input.apiKey.trim() : undefined;
  const embeddingApiKey = typeof input.embeddingApiKey === "string" ? input.embeddingApiKey.trim() : undefined;
  if ([chatApiKey, embeddingApiKey].some(key => key !== undefined && key.length > 0 && key.length < 16)) return fail("The API key is too short.", 400);
  try {
    if (embeddingRequested) {
      const selectedEmbeddingConfiguration = embeddingConfiguration as EmbeddingConfiguration;
      const candidateKey = embeddingApiKey || await getEmbeddingProviderApiKey(selectedEmbeddingConfiguration.provider);
      if (!await hasProviderTestSuccess("embedding", selectedEmbeddingConfiguration, candidateKey)) {
        return fail("Test the embedding connection successfully with these settings before saving.", 409);
      }
    }
    if (chatRequested) {
      const selectedChatConfiguration = { provider: input.provider as ChatProviderId, model: input.model as string };
      const candidateKey = chatApiKey || await getProviderApiKey(selectedChatConfiguration.provider);
      if (!await hasProviderTestSuccess("chat", selectedChatConfiguration, candidateKey)) {
        return fail("Test the chat connection successfully with these settings before saving.", 409);
      }
    }
    if (embeddingRequested) {
      const selectedEmbeddingConfiguration = embeddingConfiguration as EmbeddingConfiguration;
      if (embeddingApiKey) await saveEmbeddingProviderSecret(selectedEmbeddingConfiguration.provider, embeddingApiKey);
      else if (!await getEmbeddingProviderApiKey(selectedEmbeddingConfiguration.provider)) {
        return fail(`Configure an API key for ${selectedEmbeddingConfiguration.provider} embeddings before saving this model.`, 400);
      }
      await saveEmbeddingSettings(selectedEmbeddingConfiguration);
    }
    if (chatRequested) {
      if (chatApiKey) await saveProviderSecret(input.provider as ChatProviderId, chatApiKey);
      await saveProviderSettings({ provider: input.provider as ChatProviderId, model: input.model as string });
    }
    return Response.json({ saved: true }, { headers });
  } catch (error) {
    const detail = adminErrorDetail(error, "Could not save provider settings.");
    return fail([chatApiKey, embeddingApiKey].filter((key): key is string => Boolean(key))
      .reduce((text, key) => text.replaceAll(key, "[redacted]"), detail), 503);
  }
}
