import { afterEach, beforeEach, expect, it, vi } from "vitest";

const send = vi.fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>();
beforeEach(() => {
  vi.stubGlobal("fetch", send.mockReset());
  vi.stubEnv("SUPABASE_URL", "https://database.test");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "sb_secret_test");
  vi.stubEnv("PROVIDER_CHAT_RPM", "10");
  vi.stubEnv("PROVIDER_CHAT_RPD", "100");
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

it("denies exhausted or malformed shared admission before any provider dispatch", async () => {
  const { guardedProviderFetch } = await import("../ai/provider");
  const request = guardedProviderFetch("chat", "test-model");
  for (const body of [{ allowed: false, retryAfter: 60 }, { allowed: "yes" }]) {
    send.mockReset().mockResolvedValue(Response.json(body));
    await expect(request("https://generativelanguage.googleapis.com/v1beta/models/test-model:generateContent", { method: "POST" })).rejects.toThrow();
    expect(send.mock.calls.map(([url]) => new URL(String(url)).hostname)).toEqual(["database.test"]);
  }
});

it("dispatches once after shared admission and records a quota cooldown without retrying", async () => {
  const { guardedProviderFetch } = await import("../ai/provider");
  send.mockImplementation(async (url) => new URL(String(url)).hostname === "database.test"
    ? Response.json(new URL(String(url)).pathname.endsWith("admit_provider_request") ? { allowed: true } : true)
    : Response.json({ error: { details: [{ retryDelay: "17s" }] } }, { status: 429 }));
  const response = await guardedProviderFetch("chat", "test-model")(
    "https://generativelanguage.googleapis.com/v1beta/models/test-model:generateContent", { method: "POST" },
  );
  expect(response.status).toBe(429);
  expect(send.mock.calls.filter(([url]) => new URL(String(url)).hostname === "generativelanguage.googleapis.com")).toHaveLength(1);
  const cooldown = send.mock.calls.find(([url]) => new URL(String(url)).pathname.endsWith("set_provider_cooldown"));
  expect(JSON.parse(String(cooldown?.[1]?.body))).toEqual({ p_model: "test-model", p_seconds: 17 });
  expect(send.mock.calls.every(([url]) => !/billing|projects\//.test(String(url)))).toBe(true);
});

it("requires explicit valid budgets instead of silently allowing unconfigured requests", async () => {
  const { guardedProviderFetch } = await import("../ai/provider");
  vi.stubEnv("PROVIDER_CHAT_RPM", "");
  await expect(guardedProviderFetch("chat", "test-model")("https://generativelanguage.googleapis.com/v1beta/models/test-model:generateContent", { method: "POST" })).rejects.toThrow();
  expect(send).not.toHaveBeenCalled();
});

it("rejects a different model before dispatch instead of permitting an unbudgeted fallback", async () => {
  const { guardedProviderFetch } = await import("../ai/provider");
  send.mockResolvedValue(Response.json({ allowed: true }));
  await expect(guardedProviderFetch("chat", "test-model")("https://generativelanguage.googleapis.com/v1beta/models/other-model:generateContent", { method: "POST" })).rejects.toThrow();
  expect(send).not.toHaveBeenCalled();
});
