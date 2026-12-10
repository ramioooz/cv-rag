import { NextRequest } from "next/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createSession } from "../../../../lib/admin/session";
import { GET, PATCH } from "./route";

const { supabaseRequest } = vi.hoisted(() => ({ supabaseRequest: vi.fn() }));
vi.mock("../../../../lib/supabase/server", () => ({ supabaseRequest }));

const secret = "test-session-secret-with-over-32-bytes";
function request(method: "GET" | "PATCH", body?: unknown, authorized = true) {
  vi.stubEnv("ADMIN_SESSION_SECRET", secret);
  return new NextRequest("https://portfolio.test/api/admin/system-settings", {
    method,
    headers: {
      origin: "https://portfolio.test",
      ...(body !== undefined && { "content-type": "application/json" }),
      ...(authorized && { cookie: `admin_session=${createSession(secret)}` }),
    },
    ...(body !== undefined && { body: JSON.stringify(body) }),
  });
}

beforeEach(() => {
  vi.stubEnv("NODE_ENV", "development");
  vi.stubEnv("VERCEL", undefined);
  vi.stubEnv("PROVIDER_CHAT_RPM", "5");
  vi.stubEnv("PROVIDER_CHAT_RPD", "100");
  vi.stubEnv("PROVIDER_EMBEDDING_RPM", "7");
  vi.stubEnv("PROVIDER_EMBEDDING_RPD", "200");
  supabaseRequest.mockReset();
});
afterEach(() => { vi.unstubAllEnvs(); vi.resetAllMocks(); });

it("requires administrator authentication before reading settings", async () => {
  expect((await GET(request("GET", undefined, false))).status).toBe(401);
  expect(supabaseRequest).not.toHaveBeenCalled();
});

it("returns saved overrides and environment fallbacks for each model", async () => {
  supabaseRequest.mockResolvedValueOnce(Response.json([
    { provider: "google", model: "gemini-3.1-flash-lite", requests_per_minute: 9, requests_per_day: 150 },
  ])).mockResolvedValueOnce(Response.json({ chatProvider: "google", chatModel: "gemini-3.1-flash-lite" }))
    .mockResolvedValueOnce(Response.json({ active: { provider: "google", model: "gemini-embedding-001", dimensions: 768 }, pending: null }));

  const response = await GET(request("GET"));

  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({
    chat: { requestsPerMinute: 9, requestsPerDay: 150, source: "saved" },
    embedding: { requestsPerMinute: 7, requestsPerDay: 200, source: "environment" },
  });
});

it("requires authentication and validates all four limits before saving", async () => {
  const values = { chatRpm: 10, chatRpd: 500, embeddingRpm: 8, embeddingRpd: 300 };
  expect((await PATCH(request("PATCH", values, false))).status).toBe(401);
  expect((await PATCH(request("PATCH", { ...values, chatRpm: 0 }))).status).toBe(400);
  expect((await PATCH(request("PATCH", { ...values, unknown: 1 }))).status).toBe(400);
  expect(supabaseRequest).not.toHaveBeenCalled();
});

it("saves chat and embedding limits together as shared model settings", async () => {
  supabaseRequest.mockResolvedValueOnce(Response.json({ chatProvider: "google", chatModel: "gemini-3.1-flash-lite" }))
    .mockResolvedValueOnce(new Response(null, { status: 204 }));
  const values = { chatRpm: 10, chatRpd: 500, embeddingRpm: 8, embeddingRpd: 300 };

  const response = await PATCH(request("PATCH", values));

  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ saved: true });
  const [path, options] = supabaseRequest.mock.calls[1];
  expect(path).toBe("/rest/v1/provider_budget_settings?on_conflict=provider,model");
  expect(options.method).toBe("POST");
  expect(options.headers.Prefer).toContain("resolution=merge-duplicates");
  expect(JSON.parse(options.body)).toEqual([
    { provider: "google", model: "gemini-3.1-flash-lite", requests_per_minute: 10, requests_per_day: 500 },
    { provider: "google", model: "gemini-embedding-001", requests_per_minute: 8, requests_per_day: 300 },
    { provider: "openai", model: "text-embedding-3-small", requests_per_minute: 8, requests_per_day: 300 },
    { provider: "openai", model: "text-embedding-3-large", requests_per_minute: 8, requests_per_day: 300 },
    { provider: "voyage", model: "voyage-4-lite", requests_per_minute: 8, requests_per_day: 300 },
  ]);
});
