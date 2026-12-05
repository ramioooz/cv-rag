import { afterEach, expect, it, vi } from "vitest";

const { supabaseRequest } = vi.hoisted(() => ({ supabaseRequest: vi.fn() }));
vi.mock("../supabase/server", () => ({ supabaseRequest }));

import { admitProviderRequest, ProviderUnavailableError, recordProviderUsage, recordProviderUsageStrict } from "./usage-limits";

afterEach(() => { vi.unstubAllEnvs(); vi.resetAllMocks(); });

it("sends the configured environment budgets to the shared atomic admission RPC", async () => {
  vi.stubEnv("PROVIDER_CHAT_RPM", "5");
  vi.stubEnv("PROVIDER_CHAT_RPD", "100");
  supabaseRequest.mockResolvedValue(Response.json({ allowed: true }));

  await admitProviderRequest("chat", "gemini-3.1-flash-lite");

  const [, options] = supabaseRequest.mock.calls[0];
  expect(JSON.parse(options.body)).toEqual({
    p_model: "gemini-3.1-flash-lite", p_minute_limit: 5, p_day_limit: 100,
  });
});

it("fails closed on invalid environment budgets while letting database overrides take precedence", async () => {
  vi.stubEnv("PROVIDER_CHAT_RPM", "invalid");
  vi.stubEnv("PROVIDER_CHAT_RPD", "");
  supabaseRequest.mockResolvedValue(Response.json({ allowed: true }));

  await admitProviderRequest("chat", "gemini-3.1-flash-lite");

  const [, options] = supabaseRequest.mock.calls[0];
  expect(JSON.parse(options.body)).toEqual({
    p_model: "gemini-3.1-flash-lite", p_minute_limit: null, p_day_limit: null,
  });
});

it("rejects a denied or unavailable admission without retrying the provider", async () => {
  vi.stubEnv("PROVIDER_CHAT_RPM", "5");
  vi.stubEnv("PROVIDER_CHAT_RPD", "100");
  supabaseRequest.mockResolvedValue(Response.json({ allowed: false, retryAfter: 10 }));

  await expect(admitProviderRequest("chat", "gemini-3.1-flash-lite")).rejects.toMatchObject({ retryAfter: 10 });
  supabaseRequest.mockResolvedValue(new Response("database error", { status: 503 }));
  await expect(admitProviderRequest("chat", "gemini-3.1-flash-lite")).rejects.toBeInstanceOf(ProviderUnavailableError);
});

it("requires the usage RPC to confirm accounting", async () => {
  supabaseRequest.mockResolvedValueOnce(Response.json(true));
  await expect(recordProviderUsageStrict("google", "gemini-3.1-flash-lite", 1, 1)).resolves.toBeUndefined();

  supabaseRequest.mockResolvedValue(Response.json(false));

  await expect(recordProviderUsageStrict("google", "gemini-3.1-flash-lite", 1, 1))
    .rejects.toThrow("Could not record provider usage.");

  supabaseRequest.mockRejectedValueOnce(new Error("database unavailable"));
  await expect(recordProviderUsageStrict("google", "gemini-3.1-flash-lite", 1, 1))
    .rejects.toThrow("Could not record provider usage.");
});

it("records successful usage while keeping missing token counts unknown", async () => {
  supabaseRequest.mockResolvedValue(Response.json(true));
  await recordProviderUsage("google", "gemini-embedding-001", null, 0);
  const analytics = supabaseRequest.mock.calls.find(([path]) => path === "/rest/v1/portfolio_analytics_events");
  expect(analytics).toBeDefined();
  expect(JSON.parse(analytics![1].body)).toMatchObject({
    source: "admin", event_type: "embedding_request", outcome: "success",
    input_tokens: null, estimated_cost_usd: null,
  });
});

it("records denied shared budget requests without treating them as paid calls", async () => {
  supabaseRequest.mockResolvedValue(Response.json({ allowed: false, retryAfter: 10 }));
  await expect(admitProviderRequest("google", "chat", "gemini-3.1-flash-lite")).rejects.toMatchObject({ retryAfter: 10 });
  const analytics = supabaseRequest.mock.calls.find(([path]) => path === "/rest/v1/portfolio_analytics_events");
  expect(JSON.parse(analytics![1].body)).toMatchObject({ event_type: "rate_limit", outcome: "denied", estimated_cost_usd: 0 });
});
