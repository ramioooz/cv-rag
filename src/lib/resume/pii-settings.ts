import "server-only";
import { adminResponseError } from "../admin/error-detail";
import { supabaseRequest } from "../supabase/server";

export type PiiRedactionSettings = { active: boolean; pending: boolean | null };

export async function getPiiRedactionSettings(): Promise<PiiRedactionSettings> {
  const response = await supabaseRequest("/rest/v1/rpc/read_pii_redaction_settings", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: "{}",
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) throw new Error(await adminResponseError(response, "Could not read PII redaction settings."));
  const value: unknown = await response.json();
  if (!value || typeof value !== "object" || typeof (value as Record<string, unknown>).active !== "boolean"
    || ((value as Record<string, unknown>).pending !== null && typeof (value as Record<string, unknown>).pending !== "boolean")) {
    throw new Error("PII redaction settings returned an invalid result.");
  }
  return value as PiiRedactionSettings;
}

export async function getEffectivePiiRedaction(): Promise<boolean> {
  const settings = await getPiiRedactionSettings();
  return settings.pending ?? settings.active;
}
