import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { admitProviderRequest, recordProviderCooldown, type ProviderKind } from "./usage-limits";

export const chatModelId = "gemini-3.1-flash-lite";
export const embeddingModelId = "gemini-embedding-001";

export function guardedProviderFetch(kind: ProviderKind, model: string): typeof fetch {
  return async (input, init) => {
    const request = input instanceof Request ? input : undefined;
    const url = new URL(request?.url ?? String(input));
    const operations = kind === "chat" ? ["generateContent", "streamGenerateContent"] : ["embedContent", "batchEmbedContents"];
    if (url.protocol !== "https:" || url.hostname !== "generativelanguage.googleapis.com"
        || !operations.some(operation => url.pathname === `/v1beta/models/${model}:${operation}`)
        || (init?.method ?? request?.method ?? "GET").toUpperCase() !== "POST") {
      throw new Error("Unsupported model request.");
    }
    const signal = init?.signal ?? request?.signal ?? undefined;
    await admitProviderRequest(kind, model, signal ?? undefined);
    const response = await fetch(input, { ...init, redirect: "error" });
    if (response.status === 429) {
      let seconds = Number(response.headers.get("retry-after")) || 60;
      try {
        const body = await response.clone().json();
        const delay = body?.error?.details?.find((item: { retryDelay?: string }) => typeof item.retryDelay === "string")?.retryDelay;
        if (typeof delay === "string" && /^\d+(?:\.\d+)?s$/.test(delay)) seconds = Math.ceil(parseFloat(delay));
      } catch { /* A missing retry hint uses a conservative cooldown. */ }
      await recordProviderCooldown(model, Number.isFinite(seconds) ? seconds : 60);
    }
    return response;
  };
}

export const chatProvider = createGoogleGenerativeAI({ fetch: guardedProviderFetch("chat", chatModelId) });
export const embeddingProvider = createGoogleGenerativeAI({ fetch: guardedProviderFetch("embedding", embeddingModelId) });
