import "server-only";
import { supabaseRequest } from "../supabase/server";
import { adminResponseError } from "../admin/error-detail";
import type { ChatProviderId, EmbeddingProviderId } from "./provider-registry";

export async function readProviderSecret(provider: ChatProviderId) {
  const response = await supabaseRequest("/rest/v1/rpc/read_ai_provider_secret", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ p_provider: provider }), signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) throw new Error("Could not read the provider API key.");
  const value: unknown = await response.json();
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

export async function getProviderApiKey(provider: ChatProviderId) {
  return readProviderSecret(provider);
}

export async function saveProviderSecret(provider: ChatProviderId, apiKey: string) {
  const response = await supabaseRequest("/rest/v1/rpc/save_ai_provider_secret", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ p_provider: provider, p_api_key: apiKey.trim() }), signal: AbortSignal.timeout(5000),
  });
  if (!response.ok || await response.json() !== true) throw new Error("Could not save the provider API key.");
}

export async function readEmbeddingProviderSecret(provider: EmbeddingProviderId) {
  const response = await supabaseRequest("/rest/v1/rpc/read_ai_embedding_provider_secret", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ p_provider: provider }), signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) throw new Error("Could not read the embedding provider API key.");
  const value: unknown = await response.json();
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

export async function getEmbeddingProviderApiKey(provider: EmbeddingProviderId) {
  return readEmbeddingProviderSecret(provider);
}

export async function saveEmbeddingProviderSecret(provider: EmbeddingProviderId, apiKey: string) {
  const response = await supabaseRequest("/rest/v1/rpc/save_ai_embedding_provider_secret", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ p_provider: provider, p_api_key: apiKey.trim() }), signal: AbortSignal.timeout(5000),
  });
  if (!response.ok || await response.json() !== true) throw new Error("Could not save the embedding provider API key.");
}

export async function clearProviderSecrets() {
  const response = await supabaseRequest("/rest/v1/rpc/delete_saved_ai_provider_keys", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: "{}", signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) throw new Error(await adminResponseError(response, "Could not delete the saved provider API keys."));
  const result: unknown = await response.json().catch(() => null);
  if (result !== true) throw new Error("The database did not confirm deleting the saved provider API keys.");
}
