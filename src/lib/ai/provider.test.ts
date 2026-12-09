import { afterEach, expect, it, vi } from "vitest";

const { recordUsageEvent } = vi.hoisted(() => ({ recordUsageEvent: vi.fn() }));
vi.mock("./usage-limits", () => ({ admitProviderRequest: async () => {}, recordProviderCooldown: async () => {} }));
vi.mock("../analytics/metering", () => ({ recordUsageEvent }));

import { guardedProviderFetch } from "./provider";

afterEach(() => { vi.unstubAllGlobals(); vi.resetAllMocks(); });

it("records a failed provider response without changing the response", async () => {
  vi.stubGlobal("fetch", async () => new Response("unavailable", { status: 503 }));
  const response = await guardedProviderFetch("google", "chat", "gemini-3.1-flash-lite")(
    "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.1-flash-lite:generateContent", { method: "POST" });
  expect(response.status).toBe(503);
  expect(recordUsageEvent).toHaveBeenCalledWith(expect.objectContaining({ eventType: "chat_request", outcome: "failure" }));
});

it("records a failed network request and preserves the error", async () => {
  vi.stubGlobal("fetch", async () => { throw new Error("connection failed"); });
  await expect(guardedProviderFetch("google", "embedding", "gemini-embedding-001")(
    "https://generativelanguage.googleapis.com/v1beta/models/gemini-embedding-001:embedContent", { method: "POST" }))
    .rejects.toThrow("connection failed");
  expect(recordUsageEvent).toHaveBeenCalledWith(expect.objectContaining({ eventType: "embedding_request", outcome: "failure" }));
});

it("allows Voyage only through the unscoped Atlas embedding endpoint", async () => {
  vi.stubGlobal("fetch", async () => Response.json({ ok: true }));
  const fetchVoyage = guardedProviderFetch("voyage" as never, "embedding", "voyage-4-lite");
  const response = await fetchVoyage("https://ai.mongodb.com/v1/embeddings", { method: "POST" });
  expect(response.status).toBe(200);
  await expect(fetchVoyage("https://api.openai.com/v1/embeddings", { method: "POST" })).rejects.toThrow("Unsupported model request.");
  await expect(fetchVoyage("http://ai.mongodb.com/v1/embeddings", { method: "POST" })).rejects.toThrow("Unsupported model request.");
  await expect(fetchVoyage("https://ai.mongodb.com:8443/v1/embeddings", { method: "POST" })).rejects.toThrow("Unsupported model request.");
  await expect(fetchVoyage("https://ai.mongodb.com/v1/other", { method: "POST" })).rejects.toThrow("Unsupported model request.");
});
