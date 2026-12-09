import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  generateText: vi.fn(),
  requireAdmin: vi.fn(),
  adminErrorDetail: vi.fn((_error: unknown, fallback: string) => fallback),
  testEmbeddingConfiguration: vi.fn(),
  getChatModel: vi.fn(),
  getProviderApiKey: vi.fn(),
  getEmbeddingProviderApiKey: vi.fn(),
  recordProviderUsageStrict: vi.fn(),
  recordProviderTestSuccess: vi.fn(),
}));

vi.mock("ai", () => ({ generateText: mocks.generateText }));
vi.mock("../../../../../lib/admin/access", () => ({ requireAdmin: mocks.requireAdmin }));
vi.mock("../../../../../lib/admin/error-detail", () => ({ adminErrorDetail: mocks.adminErrorDetail }));
vi.mock("../../../../../lib/ai/embeddings", () => ({ testEmbeddingConfiguration: mocks.testEmbeddingConfiguration }));
vi.mock("../../../../../lib/ai/provider-registry", () => ({
  getChatModel: mocks.getChatModel,
  isChatModel: (provider: string, model: string) => provider === "google" && model === "gemini-3.1-flash-lite",
  isChatProvider: (provider: string) => provider === "google",
  isEmbeddingConfiguration: (value: Record<string, unknown>) =>
    (value.provider === "google" && value.model === "gemini-embedding-001" && [768, 1536].includes(value.dimensions as number))
    || (value.provider === "voyage" && value.model === "voyage-4-lite" && value.dimensions === 1024),
  isEmbeddingProvider: (provider: string) => provider === "google" || provider === "voyage",
}));
vi.mock("../../../../../lib/ai/provider-secrets", () => ({
  getProviderApiKey: mocks.getProviderApiKey,
  getEmbeddingProviderApiKey: mocks.getEmbeddingProviderApiKey,
}));
vi.mock("../../../../../lib/ai/usage-limits", () => ({ recordProviderUsageStrict: mocks.recordProviderUsageStrict }));
vi.mock("../../../../../lib/admin/provider-readiness", () => ({ recordProviderTestSuccess: mocks.recordProviderTestSuccess }));

import { POST } from "./route";

function request(body: Record<string, unknown>): NextRequest {
  return new NextRequest("https://portfolio.example/api/admin/provider-settings/test", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.requireAdmin.mockReturnValue(undefined);
  mocks.generateText.mockResolvedValue({ usage: { inputTokens: 1, outputTokens: 1 } });
  mocks.testEmbeddingConfiguration.mockResolvedValue(2);
  mocks.recordProviderUsageStrict.mockResolvedValue(undefined);
  mocks.recordProviderTestSuccess.mockResolvedValue(undefined);
});

afterEach(() => vi.unstubAllEnvs());

it("records readiness after a successful chat test", async () => {
  const apiKey = "chat-test-key-with-enough-length";
  const response = await POST(request({ kind: "chat", provider: "google", model: "gemini-3.1-flash-lite", apiKey }));

  expect(response.status).toBe(200);
  expect(mocks.generateText).toHaveBeenCalledWith(expect.objectContaining({ maxOutputTokens: 16 }));
  expect(mocks.recordProviderUsageStrict.mock.invocationCallOrder[0]).toBeLessThan(mocks.recordProviderTestSuccess.mock.invocationCallOrder[0]);
  expect(mocks.recordProviderTestSuccess).toHaveBeenCalledWith("chat", { provider: "google", model: "gemini-3.1-flash-lite" }, apiKey);
});

it("records readiness after a successful embedding test", async () => {
  const apiKey = "embedding-test-key-with-enough-length";
  const response = await POST(request({ kind: "embedding", provider: "google", model: "gemini-embedding-001", dimensions: 768, apiKey }));

  expect(response.status).toBe(200);
  expect(mocks.recordProviderUsageStrict.mock.invocationCallOrder[0]).toBeLessThan(mocks.recordProviderTestSuccess.mock.invocationCallOrder[0]);
  expect(mocks.recordProviderTestSuccess).toHaveBeenCalledWith("embedding", { provider: "google", model: "gemini-embedding-001", dimensions: 768 }, apiKey);
});

it("tests and records readiness for a Voyage embedding configuration", async () => {
  const apiKey = "voyage-test-key-with-enough-length";
  const configuration = { provider: "voyage", model: "voyage-4-lite", dimensions: 1024 };
  const response = await POST(request({ kind: "embedding", ...configuration, apiKey }));

  expect(response.status).toBe(200);
  expect(mocks.testEmbeddingConfiguration).toHaveBeenCalledWith(configuration, apiKey);
  expect(mocks.recordProviderUsageStrict).toHaveBeenCalledWith("voyage", "voyage-4-lite", 2);
  expect(mocks.recordProviderTestSuccess).toHaveBeenCalledWith("embedding", configuration, apiKey);
});

it("rejects unsupported embedding models and dimensions before calling the provider", async () => {
  const modelResponse = await POST(request({ kind: "embedding", provider: "voyage", model: "unknown", dimensions: 1024 }));
  const dimensionResponse = await POST(request({ kind: "embedding", provider: "voyage", model: "voyage-4-lite", dimensions: 768 }));

  expect(modelResponse.status).toBe(400);
  expect(dimensionResponse.status).toBe(400);
  expect(mocks.testEmbeddingConfiguration).not.toHaveBeenCalled();
  expect(mocks.recordProviderTestSuccess).not.toHaveBeenCalled();
});

it("does not record readiness when the provider test fails", async () => {
  mocks.generateText.mockRejectedValueOnce(new Error("provider unavailable"));
  const response = await POST(request({ kind: "chat", provider: "google", model: "gemini-3.1-flash-lite", apiKey: "chat-test-key-with-enough-length" }));

  expect(response.status).toBe(502);
  expect(mocks.recordProviderTestSuccess).not.toHaveBeenCalled();
});

it("does not record readiness when provider usage cannot be saved", async () => {
  mocks.recordProviderUsageStrict.mockRejectedValueOnce(new Error("usage store unavailable"));
  const response = await POST(request({ kind: "chat", provider: "google", model: "gemini-3.1-flash-lite", apiKey: "chat-test-key-with-enough-length" }));

  expect(response.status).toBe(502);
  expect(mocks.recordProviderTestSuccess).not.toHaveBeenCalled();
});

it("does not claim a successful test when readiness cannot be saved", async () => {
  mocks.recordProviderTestSuccess.mockRejectedValueOnce(new Error("database unavailable"));
  const response = await POST(request({ kind: "chat", provider: "google", model: "gemini-3.1-flash-lite", apiKey: "chat-test-key-with-enough-length" }));

  expect(response.status).toBe(503);
  expect(response.headers.get("cache-control")).toBe("no-store");
});
