import { afterEach, expect, it, vi } from "vitest";

const { supabaseRequest } = vi.hoisted(() => ({ supabaseRequest: vi.fn() }));
vi.mock("../supabase/server", () => ({ supabaseRequest }));

import { recordUsageEvent, withPublicUsageContext } from "./metering";

afterEach(() => { vi.resetAllMocks(); vi.unstubAllEnvs(); });

it("stores paid-tier cost snapshots with server-derived request context", async () => {
  vi.stubEnv("IP_HASH_SALT", "test-secret-with-at-least-thirty-two-bytes");
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("VERCEL", "1");
  supabaseRequest.mockResolvedValue(new Response(null, { status: 201 }));
  await withPublicUsageContext(new Headers({ "x-vercel-forwarded-for": "203.0.113.4", "x-vercel-ip-country": "AE" }), "portfolio.test", async () => {
    await recordUsageEvent({ eventType: "chat_request", provider: "google", model: "gemini-3.1-flash-lite",
      outcome: "success", inputTokens: 1000, outputTokens: 200 });
  });
  const body = JSON.parse(supabaseRequest.mock.calls[0][1].body);
  expect(body).toMatchObject({ source: "public", source_key: expect.stringMatching(/^[a-f0-9]{64}$/), country_code: "AE",
    event_type: "chat_request", input_tokens: 1000, output_tokens: 200,
    estimated_cost_usd: 0.00055, price_version: "2026-12-05" });
});

it("records public calls without cookies and keeps missing token usage unpriced", async () => {
  vi.stubEnv("IP_HASH_SALT", "test-secret-with-at-least-thirty-two-bytes");
  vi.stubEnv("NODE_ENV", "development");
  supabaseRequest.mockResolvedValue(new Response(null, { status: 201 }));
  await withPublicUsageContext(new Headers(), "localhost", async () => {
    await recordUsageEvent({ eventType: "embedding_request", provider: "google", model: "gemini-embedding-001",
      outcome: "success", inputTokens: null, outputTokens: 0 });
  });
  const body = JSON.parse(supabaseRequest.mock.calls[0][1].body);
  expect(body.source).toBe("public");
  expect(body.country_code).toBe("LOCALHOST");
  expect(body.environment).toBe("development");
  expect(body.estimated_cost_usd).toBeNull();
});

it("records cache hits and pre-dispatch denials as zero-cost events", async () => {
  supabaseRequest.mockResolvedValue(new Response(null, { status: 201 }));
  await recordUsageEvent({ eventType: "chat_request", outcome: "cache_hit" });
  await recordUsageEvent({ eventType: "rate_limit", outcome: "denied" });
  for (const [, options] of supabaseRequest.mock.calls) {
    const body = JSON.parse(options.body);
    expect(body.estimated_cost_usd).toBe(0);
    expect(body.price_version).toBe("no-dispatch-v1");
  }
});

it("does not interrupt provider responses if analytics storage is unavailable", async () => {
  supabaseRequest.mockRejectedValue(new Error("database unavailable"));
  await expect(recordUsageEvent({ eventType: "chat_request", outcome: "failure" })).resolves.toBeUndefined();
});
