import "server-only";
import { adminResponseError } from "../admin/error-detail";
import { supabaseRequest } from "../supabase/server";
import {
  chatModels, embeddingModels, isChatModel, isChatProvider, isEmbeddingConfiguration, isEmbeddingProvider,
  type ActiveChatConfiguration, type ChatProviderId, type EmbeddingConfiguration, type EmbeddingProviderId,
} from "./provider-registry";
import { getEmbeddingProviderApiKey, getProviderApiKey as readProviderApiKey } from "./provider-secrets";

export type { ActiveChatConfiguration };
export type EmbeddingSettings = { active: EmbeddingConfiguration; pending: EmbeddingConfiguration | null };
export type PublicProviderSettings = ActiveChatConfiguration & {
  configuredProviders: Record<ChatProviderId, boolean>;
  embedding: EmbeddingSettings;
  configuredEmbeddingProviders: Record<EmbeddingProviderId, boolean>;
};

async function rpc(name: string, body?: object) {
  const response = await supabaseRequest(`/rest/v1/rpc/${name}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    ...(body && { body: JSON.stringify(body) }),
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) throw new Error(await adminResponseError(response, `Could not call ${name}.`));
  return response.json() as Promise<unknown>;
}

function parseChatConfiguration(value: unknown): ActiveChatConfiguration {
  if (!value || typeof value !== "object") throw new Error("Provider settings are invalid.");
  const record = value as Record<string, unknown>;
  if (!isChatProvider(record.chatProvider) || !isChatModel(record.chatProvider, record.chatModel)) {
    throw new Error("The saved chat provider or model is not supported.");
  }
  return { provider: record.chatProvider, model: record.chatModel };
}

function parseEmbeddingConfiguration(value: unknown): EmbeddingConfiguration {
  if (!isEmbeddingConfiguration(value)) throw new Error("The saved embedding provider, model, or dimensions are not supported.");
  return { provider: value.provider, model: value.model, dimensions: value.dimensions };
}

function parseEmbeddingSettings(value: unknown): EmbeddingSettings {
  if (!value || typeof value !== "object") throw new Error("Embedding settings are invalid.");
  const record = value as Record<string, unknown>;
  return {
    active: parseEmbeddingConfiguration(record.active),
    pending: record.pending === null ? null : parseEmbeddingConfiguration(record.pending),
  };
}

export async function getActiveChatConfiguration(): Promise<ActiveChatConfiguration> {
  return parseChatConfiguration(await rpc("read_ai_provider_settings"));
}

export async function getEmbeddingSettings(): Promise<EmbeddingSettings> {
  return parseEmbeddingSettings(await rpc("read_ai_embedding_settings"));
}

export async function getActiveEmbeddingConfiguration(): Promise<EmbeddingConfiguration> {
  return (await getEmbeddingSettings()).active;
}

export async function getEffectiveEmbeddingConfiguration(): Promise<EmbeddingConfiguration> {
  const settings = await getEmbeddingSettings();
  return settings.pending ?? settings.active;
}

export async function getPreparedEmbeddingConfiguration(ingestionId: string): Promise<EmbeddingConfiguration> {
  const value = await rpc("read_resume_embedding_configuration", { p_ingestion_id: ingestionId });
  return parseEmbeddingConfiguration(value);
}

export async function getPublicProviderSettings(): Promise<PublicProviderSettings> {
  const [chatValue, embeddingValue] = await Promise.all([
    rpc("read_ai_provider_settings"), rpc("read_ai_embedding_provider_settings"),
  ]);
  const configuration = parseChatConfiguration(chatValue);
  const embedding = parseEmbeddingSettings((embeddingValue as { embedding?: unknown }).embedding);
  const chatStored = chatValue as { configuredProviders?: unknown };
  const configuredProviders = {} as Record<ChatProviderId, boolean>;
  for (const provider of Object.keys(chatModels) as ChatProviderId[]) {
    const vaultConfigured = chatStored.configuredProviders !== null && typeof chatStored.configuredProviders === "object"
      && (chatStored.configuredProviders as Record<string, unknown>)[provider] === true;
    configuredProviders[provider] = vaultConfigured || Boolean(await readProviderApiKey(provider));
  }
  const embeddingStored = embeddingValue as { configuredProviders?: unknown };
  const configuredEmbeddingProviders = {} as Record<EmbeddingProviderId, boolean>;
  for (const provider of Object.keys(embeddingModels) as EmbeddingProviderId[]) {
    const vaultConfigured = embeddingStored.configuredProviders !== null && typeof embeddingStored.configuredProviders === "object"
      && (embeddingStored.configuredProviders as Record<string, unknown>)[provider] === true;
    configuredEmbeddingProviders[provider] = vaultConfigured || Boolean(await getEmbeddingProviderApiKey(provider));
  }
  return { ...configuration, configuredProviders, embedding, configuredEmbeddingProviders };
}

export async function getProviderApiKey(provider: ChatProviderId) {
  return readProviderApiKey(provider);
}

export async function resolveActiveChatModel() {
  const configuration = await getActiveChatConfiguration();
  const apiKey = await getProviderApiKey(configuration.provider);
  if (!apiKey) throw new Error(`Configure an API key for ${configuration.provider} in Provider Settings.`);
  return { ...configuration, apiKey };
}

export async function resolveEmbeddingApiKey(configuration: EmbeddingConfiguration) {
  const apiKey = await getEmbeddingProviderApiKey(configuration.provider);
  if (!apiKey) throw new Error(`Configure a ${configuration.provider} embedding API key in Provider Settings.`);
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

export async function saveEmbeddingSettings(configuration: EmbeddingConfiguration) {
  if (!isEmbeddingConfiguration(configuration)) throw new Error("Select a supported embedding provider, model, and dimension.");
  const result = await rpc("save_ai_embedding_settings", {
    p_provider: configuration.provider,
    p_model: configuration.model,
    p_dimensions: configuration.dimensions,
  });
  if (result !== true) throw new Error("Could not save embedding settings.");
}
