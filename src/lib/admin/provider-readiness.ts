import "server-only";

import { createHmac } from "node:crypto";
import { getActiveChatConfiguration, getEffectiveEmbeddingConfiguration } from "../ai/provider-settings";
import type { ActiveChatConfiguration, EmbeddingConfiguration } from "../ai/provider-registry";
import { getEmbeddingProviderApiKey, getProviderApiKey } from "../ai/provider-secrets";
import { supabaseRequest } from "../supabase/server";

export type ProviderTestKind = "chat" | "embedding";
type ProviderTestConfiguration = ActiveChatConfiguration | EmbeddingConfiguration;
type ReadinessRecord = { fingerprint?: unknown };
type ReadinessRecords = Partial<Record<ProviderTestKind, ReadinessRecord>>;
export type ProviderSetupReadiness = { chat: boolean; embedding: boolean; ready: boolean };

function readinessSecret() {
  const secret = process.env.ADMIN_SESSION_SECRET;
  if (!secret || Buffer.byteLength(secret) < 32) throw new Error("Readiness signing secret unavailable.");
  return secret;
}

export function getProviderTestFingerprint(kind: "chat", configuration: ActiveChatConfiguration, apiKey: string): string;
export function getProviderTestFingerprint(kind: "embedding", configuration: EmbeddingConfiguration, apiKey: string): string;
export function getProviderTestFingerprint(kind: ProviderTestKind, configuration: ProviderTestConfiguration, apiKey: string): string {
  const config = kind === "chat"
    ? { provider: configuration.provider, model: configuration.model }
    : { provider: configuration.provider, model: configuration.model, dimensions: (configuration as EmbeddingConfiguration).dimensions };
  return createHmac("sha256", readinessSecret())
    .update(JSON.stringify({ version: 1, kind, config, apiKey }))
    .digest("base64url");
}

async function callReadinessRpc(name: string, body?: object): Promise<unknown> {
  const response = await supabaseRequest(`/rest/v1/rpc/${name}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    ...(body ? { body: JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) throw new Error("Could not access provider test readiness.");
  return response.json();
}

export async function recordProviderTestSuccess(kind: "chat", configuration: ActiveChatConfiguration, apiKey: string): Promise<void>;
export async function recordProviderTestSuccess(kind: "embedding", configuration: EmbeddingConfiguration, apiKey: string): Promise<void>;
export async function recordProviderTestSuccess(kind: ProviderTestKind, configuration: ProviderTestConfiguration, apiKey: string): Promise<void> {
  const fingerprint = kind === "chat"
    ? getProviderTestFingerprint("chat", configuration as ActiveChatConfiguration, apiKey)
    : getProviderTestFingerprint("embedding", configuration as EmbeddingConfiguration, apiKey);
  const response = await callReadinessRpc("record_admin_provider_test_readiness", {
    p_test_kind: kind,
    p_fingerprint: fingerprint,
  });
  if (response !== true) throw new Error("Could not record provider test readiness.");
}

export function hasProviderTestSuccess(kind: "chat", configuration: ActiveChatConfiguration, apiKey: string | null): Promise<boolean>;
export function hasProviderTestSuccess(kind: "embedding", configuration: EmbeddingConfiguration, apiKey: string | null): Promise<boolean>;
export async function hasProviderTestSuccess(kind: ProviderTestKind, configuration: ProviderTestConfiguration, apiKey: string | null): Promise<boolean> {
  if (!apiKey) return false;
  try {
    const recordsValue = await callReadinessRpc("read_admin_provider_test_readiness");
    if (!recordsValue || typeof recordsValue !== "object" || Array.isArray(recordsValue)) return false;
    const records = recordsValue as ReadinessRecords;
    return kind === "chat"
      ? fingerprintMatches(records, "chat", configuration as ActiveChatConfiguration, apiKey)
      : fingerprintMatches(records, "embedding", configuration as EmbeddingConfiguration, apiKey);
  } catch {
    return false;
  }
}

function storedFingerprint(records: ReadinessRecords, kind: ProviderTestKind): string | null {
  const value = records[kind]?.fingerprint;
  return typeof value === "string" ? value : null;
}

function fingerprintMatches(records: ReadinessRecords, kind: "chat", configuration: ActiveChatConfiguration, apiKey: string | null): boolean;
function fingerprintMatches(records: ReadinessRecords, kind: "embedding", configuration: EmbeddingConfiguration, apiKey: string | null): boolean;
function fingerprintMatches(records: ReadinessRecords, kind: ProviderTestKind, configuration: ProviderTestConfiguration, apiKey: string | null): boolean {
  if (!apiKey) return false;
  try {
    const fingerprint = kind === "chat"
      ? getProviderTestFingerprint("chat", configuration as ActiveChatConfiguration, apiKey)
      : getProviderTestFingerprint("embedding", configuration as EmbeddingConfiguration, apiKey);
    return storedFingerprint(records, kind) === fingerprint;
  } catch {
    return false;
  }
}

export async function getProviderSetupReadiness(): Promise<ProviderSetupReadiness> {
  const unavailable = { chat: false, embedding: false, ready: false };
  try {
    const [chat, embedding, recordsValue] = await Promise.all([
      getActiveChatConfiguration(),
      getEffectiveEmbeddingConfiguration(),
      callReadinessRpc("read_admin_provider_test_readiness"),
    ]);
    if (!recordsValue || typeof recordsValue !== "object" || Array.isArray(recordsValue)) return unavailable;
    const records = recordsValue as ReadinessRecords;
    const [chatApiKey, embeddingApiKey] = await Promise.all([
      getProviderApiKey(chat.provider),
      getEmbeddingProviderApiKey(embedding.provider),
    ]);
    const chatReady = fingerprintMatches(records, "chat", chat, chatApiKey);
    const embeddingReady = fingerprintMatches(records, "embedding", embedding, embeddingApiKey);
    return { chat: chatReady, embedding: embeddingReady, ready: chatReady && embeddingReady };
  } catch {
    return unavailable;
  }
}
