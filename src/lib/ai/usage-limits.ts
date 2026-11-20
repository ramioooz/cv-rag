import { supabaseRequest } from "../supabase/server";

export type ProviderKind = "chat" | "embedding";
export class ProviderUnavailableError extends Error {
  constructor(message = "The model service is temporarily unavailable.") { super(message); }
}
export class ProviderQuotaError extends ProviderUnavailableError {
  constructor(readonly retryAfter: number) { super("The shared model allowance is temporarily exhausted."); }
}

function budget(name: string) {
  const raw = process.env[name]?.trim() ?? "";
  if (!/^[1-9]\d{0,6}$/.test(raw) || Number(raw) > 1_000_000) throw new ProviderUnavailableError("Configure explicit model request budgets.");
  return Number(raw);
}

export async function admitProviderRequest(kind: ProviderKind, model: string, signal?: AbortSignal) {
  const prefix = kind === "chat" ? "PROVIDER_CHAT" : "PROVIDER_EMBEDDING";
  const minute = budget(`${prefix}_RPM`), day = budget(`${prefix}_RPD`);
  const response = await supabaseRequest("/rest/v1/rpc/admit_provider_request", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ p_model: model, p_minute_limit: minute, p_day_limit: day }),
    signal: AbortSignal.any([...(signal ? [signal] : []), AbortSignal.timeout(3000)]),
  });
  if (!response.ok) throw new ProviderUnavailableError();
  const value: unknown = await response.json();
  if (!value || typeof value !== "object" || !("allowed" in value)) throw new ProviderUnavailableError();
  if (value.allowed === true) return;
  if (value.allowed === false && "retryAfter" in value && typeof value.retryAfter === "number"
      && Number.isSafeInteger(value.retryAfter) && value.retryAfter > 0 && value.retryAfter <= 90_000) {
    throw new ProviderQuotaError(value.retryAfter);
  }
  throw new ProviderUnavailableError();
}

export async function recordProviderCooldown(model: string, seconds: number) {
  const response = await supabaseRequest("/rest/v1/rpc/set_provider_cooldown", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ p_model: model, p_seconds: Math.min(90_000, Math.max(1, Math.ceil(seconds))) }),
    signal: AbortSignal.timeout(3000),
  });
  if (!response.ok || await response.json() !== true) throw new ProviderUnavailableError();
}

export async function recordProviderUsage(model: string, input: number, output = 0) {
  if (![input, output].every(value => Number.isSafeInteger(value) && value >= 0)) return;
  try {
    await supabaseRequest("/rest/v1/rpc/record_provider_usage", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ p_model: model, p_input_tokens: input, p_output_tokens: output }),
      signal: AbortSignal.timeout(1000),
    });
  } catch { /* Usage reporting must not discard an already validated response. */ }
}
