import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const sources = vi.hoisted(() => ({
  getActiveChatConfiguration: vi.fn(),
  getEffectiveEmbeddingConfiguration: vi.fn(),
  getProviderApiKey: vi.fn(),
  getEmbeddingProviderApiKey: vi.fn(),
  supabaseRequest: vi.fn(),
}));

vi.mock("../ai/provider-settings", () => ({
  getActiveChatConfiguration: sources.getActiveChatConfiguration,
  getEffectiveEmbeddingConfiguration: sources.getEffectiveEmbeddingConfiguration,
}));
vi.mock("../ai/provider-secrets", () => ({
  getProviderApiKey: sources.getProviderApiKey,
  getEmbeddingProviderApiKey: sources.getEmbeddingProviderApiKey,
}));
vi.mock("../supabase/server", () => ({ supabaseRequest: sources.supabaseRequest }));

import { getProviderSetupReadiness, getProviderTestFingerprint } from "./provider-readiness";

describe("provider test fingerprints", () => {
  beforeEach(() => {
    vi.stubEnv("ADMIN_SESSION_SECRET", "provider-readiness-test-secret-at-least-32-bytes");
    sources.getActiveChatConfiguration.mockReset().mockResolvedValue({ provider: "google", model: "gemini-3.1-flash-lite" });
    sources.getEffectiveEmbeddingConfiguration.mockReset().mockResolvedValue({ provider: "google", model: "gemini-embedding-001", dimensions: 768 });
    sources.getProviderApiKey.mockReset().mockResolvedValue("chat-api-key-one");
    sources.getEmbeddingProviderApiKey.mockReset().mockResolvedValue("embedding-api-key-one");
    sources.supabaseRequest.mockReset();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("changes when the tested chat model or key changes", () => {
    const config = { provider: "google", model: "gemini-3.1-flash-lite" } as const;
    const initial = getProviderTestFingerprint("chat", config, "provider-api-key-one");

    expect(getProviderTestFingerprint("chat", config, "provider-api-key-one")).toBe(initial);
    expect(getProviderTestFingerprint("chat", { provider: "openai", model: "gpt-6-luna" }, "provider-api-key-one")).not.toBe(initial);
    expect(getProviderTestFingerprint("chat", config, "provider-api-key-two")).not.toBe(initial);
  });

  it("changes when the embedding dimensions change", () => {
    const config = { provider: "google", model: "gemini-embedding-001", dimensions: 768 } as const;
    const initial = getProviderTestFingerprint("embedding", config, "embedding-api-key-one");

    expect(getProviderTestFingerprint("embedding", { ...config, dimensions: 1536 }, "embedding-api-key-one")).not.toBe(initial);
  });

  it("fails closed when the signing secret is missing or too short", () => {
    vi.stubEnv("ADMIN_SESSION_SECRET", undefined);
    expect(() => getProviderTestFingerprint("chat", { provider: "google", model: "gemini-3.1-flash-lite" }, "provider-api-key-one"))
      .toThrow("Readiness signing secret unavailable.");

    vi.stubEnv("ADMIN_SESSION_SECRET", "short");
    expect(() => getProviderTestFingerprint("chat", { provider: "google", model: "gemini-3.1-flash-lite" }, "provider-api-key-one"))
      .toThrow("Readiness signing secret unavailable.");
  });

  it("locks readiness when a current key differs from the last successful test", async () => {
    const chat = { provider: "google", model: "gemini-3.1-flash-lite" } as const;
    const embedding = { provider: "google", model: "gemini-embedding-001", dimensions: 768 } as const;
    const records = {
      chat: { fingerprint: getProviderTestFingerprint("chat", chat, "chat-api-key-one") },
      embedding: { fingerprint: getProviderTestFingerprint("embedding", embedding, "embedding-api-key-one") },
    };
    sources.supabaseRequest.mockImplementation(async () => Response.json(records));

    expect(await getProviderSetupReadiness()).toEqual({ chat: true, embedding: true, ready: true });

    sources.getProviderApiKey.mockResolvedValue("chat-api-key-two");
    expect(await getProviderSetupReadiness()).toEqual({ chat: false, embedding: true, ready: false });
  });
});
