import "server-only";
import { adminResponseError } from "../admin/error-detail";
import { supabaseRequest } from "../supabase/server";
import {
  chatModels, isChatModel, isChatProvider, type ChatProviderId,
} from "./provider-registry";
import { getProviderApiKey as readProviderApiKey } from "./provider-secrets";

export type ActiveChatConfiguration = { provider: ChatProviderId; model: string };
export type PublicProviderSettings = ActiveChatConfiguration & { configuredProviders: Record<ChatProviderId, boolean> };

async function rpc(name: string, body?: object) {
  const response = await supabaseRequest(`/rest/v1/rpc/${name}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    ...(body && { body: JSON.stringify(body) }),
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) throw new Error(await adminResponseError(response, "Could not read provider settings."));
  return response.json() as Promise<unknown>;
}

function parseConfiguration(value: unknown): ActiveChatConfiguration {
  if (!value || typeof value !== "object") throw new Error("Provider settings are invalid.");
  const record = value as Record<string, unknown>;
  if (!isChatProvider(record.chatProvider) || !isChatModel(record.chatProvider, record.chatModel)) {
    throw new Error("The saved chat provider or model is not supported.");
  }
  return { provider: record.chatProvider, model: record.chatModel };
}

export async function getActiveChatConfiguration(): Promise<ActiveChatConfiguration> {
  return parseConfiguration(await rpc("read_ai_provider_settings"));
}

export async function getPublicProviderSettings(): Promise<PublicProviderSettings> {
  const value = await rpc("read_ai_provider_settings");
  const configuration = parseConfiguration(value);
  const configuredProviders = {} as Record<ChatProviderId, boolean>;
  const stored = value as { configuredProviders?: unknown };
  for (const provider of Object.keys(chatModels) as ChatProviderId[]) {
    const vaultConfigured = stored.configuredProviders !== null && typeof stored.configuredProviders === "object"
      && (stored.configuredProviders as Record<string, unknown>)[provider] === true;
    configuredProviders[provider] = vaultConfigured || Boolean(await readProviderApiKey(provider));
  }
  return { ...configuration, configuredProviders };
}

export async function getProviderApiKey(provider: ChatProviderId) {
  return readProviderApiKey(provider);
}

export async function resolveActiveChatModel() {
  const configuration = await getActiveChatConfiguration();
  const apiKey = await getProviderApiKey(configuration.provider);
  if (!apiKey) throw new Error(`Configure an API key for ${configuration.provider} in System Settings.`);
  return { ...configuration, apiKey };
}

export async function resolveEmbeddingApiKey() {
  const apiKey = await getProviderApiKey("google");
  if (!apiKey) throw new Error("Configure a Google Gemini API key for résumé embeddings.");
  return apiKey;
}

export async function saveProviderSettings(configuration: ActiveChatConfiguration, apiKey?: string) {
  if (!isChatProvider(configuration.provider) || !isChatModel(configuration.provider, configuration.model)) {
    throw new Error("Select a supported provider and model.");
  }
  const result = await rpc("save_ai_provider_settings", {
    p_chat_provider: configuration.provider,
    p_chat_model: configuration.model,
    p_api_key: apiKey?.trim() || null,
  });
  if (result !== true) throw new Error("Could not save provider settings.");
}
