import { admitProviderRequest, recordProviderCooldown, type ProviderKind } from "./usage-limits";
import { recordUsageEvent } from "../analytics/metering";

export type ProviderId = "google" | "openai" | "anthropic" | "voyage";
export type { ProviderKind };

const endpoints: Record<ProviderId, { host: string; paths: Record<ProviderKind, readonly string[]> }> = {
  google: {
    host: "generativelanguage.googleapis.com",
    paths: {
      chat: ["generateContent", "streamGenerateContent"],
      embedding: ["embedContent", "batchEmbedContents"],
    },
  },
  openai: {
    host: "api.openai.com",
    paths: { chat: ["/v1/responses", "/v1/chat/completions"], embedding: ["/v1/embeddings"] },
  },
  anthropic: { host: "api.anthropic.com", paths: { chat: ["/v1/messages"], embedding: [] } },
  voyage: { host: "ai.mongodb.com", paths: { chat: [], embedding: ["/v1/embeddings"] } },
};

function validProviderRequest(provider: ProviderId, kind: ProviderKind, model: string, url: URL, method: string) {
  const expected = endpoints[provider];
  if (url.protocol !== "https:" || url.hostname !== expected.host || url.port !== "" || method.toUpperCase() !== "POST") return false;
  if (provider === "google") {
    return expected.paths[kind].some(operation => url.pathname === `/v1beta/models/${model}:${operation}`);
  }
  return expected.paths[kind].includes(url.pathname);
}

export function guardedProviderFetch(provider: ProviderId, kind: ProviderKind, model: string): typeof fetch;
export function guardedProviderFetch(kind: ProviderKind, model: string): typeof fetch;
export function guardedProviderFetch(providerOrKind: ProviderId | ProviderKind, kindOrModel: ProviderKind | string, optionalModel?: string): typeof fetch {
  const legacy = providerOrKind === "chat" || providerOrKind === "embedding";
  const provider: ProviderId = legacy ? "google" : providerOrKind;
  const kind: ProviderKind = legacy ? providerOrKind : kindOrModel as ProviderKind;
  const model = legacy ? kindOrModel : optionalModel as string;
  return async (input, init) => {
    const request = input instanceof Request ? input : undefined;
    const url = new URL(request?.url ?? String(input));
    if (!validProviderRequest(provider, kind, model, url, init?.method ?? request?.method ?? "GET")) {
      throw new Error("Unsupported model request.");
    }
    const signal = init?.signal ?? request?.signal;
    await admitProviderRequest(provider, kind, model, signal ?? undefined);
    let response: Response;
    try {
      response = await fetch(input, { ...init, redirect: "error" });
    } catch (error) {
      await recordUsageEvent({ eventType: kind === "chat" ? "chat_request" : "embedding_request",
        provider, model, outcome: "failure" });
      throw error;
    }
    if (!response.ok) {
      await recordUsageEvent({ eventType: response.status === 429 ? "rate_limit" : kind === "chat" ? "chat_request" : "embedding_request",
        provider, model, outcome: "failure" });
    }
    if (response.status === 429) {
      let seconds = Number(response.headers.get("retry-after")) || 60;
      if (provider === "google") {
        try {
          const body = await response.clone().json();
          const delay = body?.error?.details?.find((item: { retryDelay?: string }) => typeof item.retryDelay === "string")?.retryDelay;
          if (typeof delay === "string" && /^\d+(?:\.\d+)?s$/.test(delay)) seconds = Math.ceil(parseFloat(delay));
        } catch { /* A missing retry hint uses a conservative cooldown. */ }
      }
      await recordProviderCooldown(provider, model, Number.isFinite(seconds) ? seconds : 60);
    }
    return response;
  };
}
