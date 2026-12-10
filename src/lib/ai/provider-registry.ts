import "server-only";
import { createAnthropic } from "@ai-sdk/anthropic";
import { createGoogleGenerativeAI, type GoogleEmbeddingModelOptions } from "@ai-sdk/google";
import { createOpenAI, type OpenAIEmbeddingModelOptions } from "@ai-sdk/openai";
import type { ProviderOptions } from "@ai-sdk/provider-utils";
import type { EmbeddingModel, LanguageModel } from "ai";
import { guardedProviderFetch, type ProviderKind, type ProviderId } from "./provider";

export const chatProviders = ["google", "openai", "anthropic"] as const;
export type ChatProviderId = typeof chatProviders[number];
export type ActiveChatConfiguration = { provider: ChatProviderId; model: string };
export type ProviderModel = { id: string; label: string };

export const chatModels: Record<ChatProviderId, readonly ProviderModel[]> = {
  google: [{ id: "gemini-3.1-flash-lite", label: "Gemini 3.1 Flash Lite" }],
  openai: [{ id: "gpt-6-luna", label: "GPT-6 Luna" }],
  anthropic: [{ id: "claude-haiku-5-5", label: "Claude Haiku 5.5" }],
};

export const defaultChatConfiguration = { provider: "google", model: "gemini-3.1-flash-lite" } as const;

export const embeddingProviders = ["google", "openai", "voyage"] as const;
export type EmbeddingProviderId = typeof embeddingProviders[number];
export type EmbeddingDimensions = 512 | 768 | 1024 | 1536;
export type EmbeddingConfiguration = { provider: EmbeddingProviderId; model: string; dimensions: EmbeddingDimensions };
export type EmbeddingModelOption = ProviderModel & { dimensions: readonly EmbeddingDimensions[] };

export const embeddingModels: Record<EmbeddingProviderId, readonly EmbeddingModelOption[]> = {
  google: [{ id: "gemini-embedding-001", label: "Gemini Embedding 001", dimensions: [768, 1536] }],
  openai: [
    { id: "text-embedding-3-small", label: "text-embedding-3-small", dimensions: [768, 1536] },
    { id: "text-embedding-3-large", label: "text-embedding-3-large", dimensions: [768, 1536] },
  ],
  voyage: [{ id: "voyage-4-lite", label: "Voyage 4 Lite · lowest cost", dimensions: [1024, 512] }],
};

export const defaultEmbeddingConfiguration: EmbeddingConfiguration = {
  provider: "google", model: "gemini-embedding-001", dimensions: 768,
};

export function isChatProvider(value: unknown): value is ChatProviderId {
  return typeof value === "string" && chatProviders.some(provider => provider === value);
}

export function isChatModel(provider: ChatProviderId, model: unknown): model is string {
  return typeof model === "string" && chatModels[provider].some(option => option.id === model);
}

export function isEmbeddingProvider(value: unknown): value is EmbeddingProviderId {
  return typeof value === "string" && embeddingProviders.some(provider => provider === value);
}

export function isEmbeddingModel(provider: EmbeddingProviderId, model: unknown): model is string {
  return typeof model === "string" && embeddingModels[provider].some(option => option.id === model);
}

export function isEmbeddingConfiguration(value: unknown): value is EmbeddingConfiguration {
  if (!value || typeof value !== "object") return false;
  const config = value as Record<string, unknown>;
  if (!isEmbeddingProvider(config.provider) || !isEmbeddingModel(config.provider, config.model)
      || (config.dimensions !== 512 && config.dimensions !== 768 && config.dimensions !== 1024 && config.dimensions !== 1536)) return false;
  const model = embeddingModels[config.provider].find(option => option.id === config.model);
  return model?.dimensions.includes(config.dimensions as EmbeddingDimensions) ?? false;
}

export function getChatModel(provider: ChatProviderId, model: string, apiKey: string): LanguageModel {
  const kind: ProviderKind = "chat";
  if (provider === "google") return createGoogleGenerativeAI({ apiKey, fetch: guardedProviderFetch(provider, kind, model) })(model);
  if (provider === "openai") return createOpenAI({ apiKey, fetch: guardedProviderFetch(provider, kind, model) })(model);
  return createAnthropic({ apiKey, fetch: guardedProviderFetch(provider, kind, model) })(model);
}

export function getEmbeddingModel(configuration: EmbeddingConfiguration, apiKey: string): EmbeddingModel {
  const { provider, model } = configuration;
  if (provider === "google") {
    return createGoogleGenerativeAI({ apiKey, fetch: guardedProviderFetch(provider as ProviderId, "embedding", model) }).embedding(model);
  }
  if (provider === "openai") {
    return createOpenAI({ apiKey, fetch: guardedProviderFetch(provider as ProviderId, "embedding", model) }).embedding(model);
  }
  throw new Error("Voyage embeddings use the native embedding endpoint.");
}

export function embeddingProviderOptions(configuration: EmbeddingConfiguration, taskType: "RETRIEVAL_QUERY" | "RETRIEVAL_DOCUMENT"): ProviderOptions {
  if (configuration.provider === "google") {
    return { google: { taskType, outputDimensionality: configuration.dimensions } satisfies GoogleEmbeddingModelOptions };
  }
  if (configuration.provider === "openai") return { openai: { dimensions: configuration.dimensions } satisfies OpenAIEmbeddingModelOptions };
  throw new Error("Voyage embeddings use native request options.");
}

export function providerLabel(provider: ChatProviderId) {
  return provider === "google" ? "Google Gemini" : provider === "openai" ? "OpenAI" : "Anthropic Claude";
}

export function embeddingProviderLabel(provider: EmbeddingProviderId) {
  return provider === "google" ? "Google Gemini" : provider === "openai" ? "OpenAI" : "Voyage AI";
}
