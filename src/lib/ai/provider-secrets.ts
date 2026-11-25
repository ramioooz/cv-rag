import "server-only";
import { supabaseRequest } from "../supabase/server";
import type { ChatProviderId } from "./provider-registry";

function envApiKey(provider: ChatProviderId) {
  const name = provider === "google" ? "GOOGLE_GENERATIVE_AI_API_KEY"
    : provider === "openai" ? "OPENAI_API_KEY" : "ANTHROPIC_API_KEY";
  return process.env[name]?.trim() || null;
}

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
  return await readProviderSecret(provider) ?? envApiKey(provider);
}

export async function saveProviderSecret(provider: ChatProviderId, apiKey: string) {
  const response = await supabaseRequest("/rest/v1/rpc/save_ai_provider_secret", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ p_provider: provider, p_api_key: apiKey.trim() }), signal: AbortSignal.timeout(5000),
  });
  if (!response.ok || await response.json() !== true) throw new Error("Could not save the provider API key.");
}
