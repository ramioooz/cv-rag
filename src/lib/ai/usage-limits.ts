import { supabaseRequest } from "../supabase/server";
import { recordUsageEvent } from "../analytics/metering";
import type { ProviderId } from "./provider";

export type ProviderKind = "chat" | "embedding";
export class ProviderUnavailableError extends Error {
  constructor(message = "The model service is temporarily unavailable.") { super(message); }
}
export class ProviderQuotaError extends ProviderUnavailableError {
  constructor(readonly retryAfter: number) { super("The shared model allowance is temporarily exhausted."); }
}

function budget(name: string, maximum: number) {
  const raw = process.env[name]?.trim() ?? "";
  if (!/^[1-9]\d*$/.test(raw) || Number(raw) > maximum) return null;
  return Number(raw);
}

export function admitProviderRequest(provider: ProviderId, kind: ProviderKind, model: string, signal?: AbortSignal): Promise<void>;
export function admitProviderRequest(kind: ProviderKind, model: string, signal?: AbortSignal): Promise<void>;
export async function admitProviderRequest(
  providerOrKind: ProviderId | ProviderKind, kindOrModel: ProviderKind | string,
  modelOrSignal?: string | AbortSignal, signal?: AbortSignal,
) {
  const legacy = providerOrKind === "chat" || providerOrKind === "embedding";
  const provider: ProviderId = legacy ? "google" : providerOrKind;
  const kind: ProviderKind = legacy ? providerOrKind : kindOrModel as ProviderKind;
  const model = legacy ? kindOrModel : modelOrSignal as string;
  const requestSignal = legacy ? modelOrSignal as AbortSignal | undefined : signal;
  const prefix = kind === "chat" ? "PROVIDER_CHAT" : "PROVIDER_EMBEDDING";
  const minute = budget(`${prefix}_RPM`, 1_000_000), day = budget(`${prefix}_RPD`, 10_000_000);
  const response = await supabaseRequest("/rest/v1/rpc/admit_provider_request", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...(legacy ? {} : { p_provider: provider }), p_model: model, p_minute_limit: minute, p_day_limit: day }),
    signal: AbortSignal.any([...(requestSignal ? [requestSignal] : []), AbortSignal.timeout(3000)]),
  });
  if (!response.ok) throw new ProviderUnavailableError();
  const value: unknown = await response.json();
  if (!value || typeof value !== "object" || !("allowed" in value)) throw new ProviderUnavailableError();
  if (value.allowed === true) return;
  if (value.allowed === false && "retryAfter" in value && typeof value.retryAfter === "number"
      && Number.isSafeInteger(value.retryAfter) && value.retryAfter > 0 && value.retryAfter <= 90_000) {
    await recordUsageEvent({ eventType: "rate_limit", provider, model, outcome: "denied" });
    throw new ProviderQuotaError(value.retryAfter);
  }
  throw new ProviderUnavailableError();
}

export function recordProviderCooldown(provider: ProviderId, model: string, seconds: number): Promise<void>;
export function recordProviderCooldown(model: string, seconds: number): Promise<void>;
export async function recordProviderCooldown(providerOrModel: ProviderId | string, modelOrSeconds: string | number, seconds?: number) {
  const legacy = typeof modelOrSeconds === "number";
  const provider: ProviderId = legacy ? "google" : providerOrModel as ProviderId;
  const model = legacy ? providerOrModel : modelOrSeconds as string;
  const cooldownSeconds = legacy ? modelOrSeconds : seconds ?? 1;
  const response = await supabaseRequest("/rest/v1/rpc/set_provider_cooldown", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...(legacy ? {} : { p_provider: provider }), p_model: model, p_seconds: Math.min(90_000, Math.max(1, Math.ceil(cooldownSeconds))) }),
    signal: AbortSignal.timeout(3000),
  });
  if (!response.ok || await response.json() !== true) throw new ProviderUnavailableError();
}

export function recordProviderUsage(provider: ProviderId, model: string, input: number | null, output?: number | null): Promise<void>;
export function recordProviderUsage(model: string, input: number, output?: number): Promise<void>;
export async function recordProviderUsage(providerOrModel: ProviderId | string, modelOrInput: string | number, inputOrOutput: number | null = 0, output: number | null = 0) {
  const legacy = typeof modelOrInput === "number";
  const provider: ProviderId = legacy ? "google" : providerOrModel as ProviderId;
  const model = legacy ? providerOrModel : modelOrInput as string;
  const input = legacy ? modelOrInput : inputOrOutput;
  const outputTokens = legacy ? inputOrOutput : output;
  if (![input, outputTokens].every(value => value === null || Number.isSafeInteger(value) && value >= 0)) return;
  try {
    await postProviderUsage(provider, model, input ?? 0, outputTokens ?? 0, legacy);
  } catch { /* Usage reporting must not discard an already validated response. */ }
  await recordUsageEvent({ eventType: usageEventType(model), provider, model, outcome: "success",
    inputTokens: input, outputTokens });
}

function usageEventType(model: string): "chat_request" | "embedding_request" {
  return model.startsWith("gemini-embedding-") || model.startsWith("text-embedding-") || model.startsWith("voyage-")
    ? "embedding_request" : "chat_request";
}

async function postProviderUsage(provider: ProviderId, model: string, input: number, output: number, legacy: boolean) {
  return supabaseRequest("/rest/v1/rpc/record_provider_usage", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...(legacy ? {} : { p_provider: provider }), p_model: model, p_input_tokens: input, p_output_tokens: output }),
    signal: AbortSignal.timeout(1000),
  });
}

export async function recordProviderUsageStrict(provider: ProviderId, model: string, input: number | null, output: number | null = 0): Promise<void> {
  if (![input, output].every(value => value === null || Number.isSafeInteger(value) && value >= 0)) {
    throw new ProviderUnavailableError("Could not record provider usage.");
  }
  try {
    const response = await postProviderUsage(provider, model, input ?? 0, output ?? 0, false);
    if (!response.ok || await response.json() !== true) throw new Error("Usage record was not confirmed.");
  } catch {
    throw new ProviderUnavailableError("Could not record provider usage.");
  } finally {
    await recordUsageEvent({ eventType: usageEventType(model), provider, model, outcome: "success",
      inputTokens: input, outputTokens: output });
  }
}
