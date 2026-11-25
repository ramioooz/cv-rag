import "server-only";
import { createAnthropic } from "@ai-sdk/anthropic";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createOpenAI } from "@ai-sdk/openai";
import type { LanguageModel } from "ai";
import { guardedProviderFetch, type ProviderKind } from "./provider";

export const chatProviders = ["google", "openai", "anthropic"] as const;
export type ChatProviderId = typeof chatProviders[number];
export type ProviderModel = { id: string; label: string };

export const chatModels: Record<ChatProviderId, readonly ProviderModel[]> = {
  google: [{ id: "gemini-3.1-flash-lite", label: "Gemini 3.1 Flash Lite" }],
  openai: [{ id: "gpt-6-luna", label: "GPT-6 Luna" }],
  anthropic: [{ id: "claude-haiku-5-5", label: "Claude Haiku 5.5" }],
};

export const defaultChatConfiguration = { provider: "google", model: "gemini-3.1-flash-lite" } as const;
export const embeddingProviderId = "google" as const;
export const embeddingModelId = "gemini-embedding-001" as const;
export const embeddingDimensions = 768;

export function isChatProvider(value: unknown): value is ChatProviderId {
  return typeof value === "string" && chatProviders.some(provider => provider === value);
}

export function isChatModel(provider: ChatProviderId, model: unknown): model is string {
  return typeof model === "string" && chatModels[provider].some(option => option.id === model);
}

export function getChatModel(provider: ChatProviderId, model: string, apiKey: string): LanguageModel {
  const kind: ProviderKind = "chat";
  if (provider === "google") return createGoogleGenerativeAI({ apiKey, fetch: guardedProviderFetch(provider, kind, model) })(model);
  if (provider === "openai") return createOpenAI({ apiKey, fetch: guardedProviderFetch(provider, kind, model) })(model);
  return createAnthropic({ apiKey, fetch: guardedProviderFetch(provider, kind, model) })(model);
}

export function getEmbeddingModel(apiKey: string) {
  return createGoogleGenerativeAI({ apiKey, fetch: guardedProviderFetch(embeddingProviderId, "embedding", embeddingModelId) })
    .embedding(embeddingModelId);
}

export function providerLabel(provider: ChatProviderId) {
  return provider === "google" ? "Google Gemini" : provider === "openai" ? "OpenAI" : "Anthropic Claude";
}
