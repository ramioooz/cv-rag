import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { enforceRateLimit, type RateLimitedOperation } from "./rate-limit";

const calls = vi.fn();
const request = (ip = "203.0.113.1") => new Request("https://portfolio.test/api/example", {
  headers: { "x-portfolio-client-ip": ip, "x-forwarded-for": "198.51.100.99" },
});

beforeEach(() => {
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("VERCEL", undefined);
  vi.stubEnv("CHAT_TRUSTED_IP_HEADER", "x-portfolio-client-ip");
  vi.stubEnv("IP_HASH_SALT", "test-salt-with-at-least-32-bytes-long");
  vi.stubEnv("SUPABASE_URL", "https://database.example");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "sb_secret_test");
  vi.stubGlobal("fetch", calls.mockReset().mockImplementation(async () => Response.json(true)));
});

afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

it.each<[RateLimitedOperation, number, number]>([
  ["publicChat", 10, 60], ["adminSignIn", 10, 300], ["adminTestChat", 10, 60],
  ["profileDraft", 10, 600], ["pdfPrepare", 20, 600], ["portraitUpload", 30, 600],
  ["resumePublish", 3, 600], ["profilePublish", 60, 60], ["portraitRead", 300, 60],
  ["portraitPreview", 300, 60], ["resumeDownload", 60, 60], ["consentRead", 60, 60],
  ["consentUpdate", 60, 60], ["maintenance", 10, 60],
])("enforces the approved %s allowance", async (operation, max, seconds) => {
  expect(await enforceRateLimit(request(), operation)).toBeUndefined();
  expect(calls).toHaveBeenCalledOnce();
  const [url, options] = calls.mock.calls[0];
  expect(url.pathname).toBe("/rest/v1/rpc/check_rate_limit");
  expect(JSON.parse(options.body)).toEqual({ p_ip_hash: expect.stringMatching(/^[a-f0-9]{64}$/), p_max: max, p_window: `${seconds} seconds` });
  expect(options.body).not.toContain("203.0.113.1");
  expect(options.signal).toBeInstanceOf(AbortSignal);
});

it("isolates exhausted sign-in clients and operation counters", async () => {
  const counts = new Map<string, number>();
  calls.mockImplementation(async (_url, options) => {
    const { p_ip_hash: key, p_max: max } = JSON.parse(options.body);
    const count = counts.get(key) ?? 0;
    if (count >= max) return Response.json(false);
    counts.set(key, count + 1);
    return Response.json(true);
  });
  for (let i = 0; i < 10; i++) expect(await enforceRateLimit(request(), "adminSignIn")).toBeUndefined();
  const denied = await enforceRateLimit(request(), "adminSignIn");
  expect(denied?.status).toBe(429);
  expect(denied?.headers.get("retry-after")).toBe("300");
  expect(denied?.headers.get("cache-control")).toBe("no-store");
  expect(await enforceRateLimit(request("203.0.113.2"), "adminSignIn")).toBeUndefined();
  expect(await enforceRateLimit(request(), "publicChat")).toBeUndefined();
});

it("normalizes equivalent trusted addresses into the same operation counter", async () => {
  await enforceRateLimit(request("::ffff:203.0.113.1"), "pdfPrepare");
  await enforceRateLimit(request(), "pdfPrepare");
  expect(JSON.parse(calls.mock.calls[0][1].body).p_ip_hash).toBe(JSON.parse(calls.mock.calls[1][1].body).p_ip_hash);
});

it("rejects an unverifiable identity without a database call", async () => {
  for (const ip of ["", "203.0.113.1, 203.0.113.2"]) {
    expect((await enforceRateLimit(request(ip), "publicChat"))?.status).toBe(503);
  }
  vi.stubEnv("IP_HASH_SALT", "short");
  expect((await enforceRateLimit(request(), "publicChat"))?.status).toBe(503);
  expect(calls).not.toHaveBeenCalled();
});

it("fails closed for transport failures, database errors, and malformed admission", async () => {
  calls.mockRejectedValueOnce(new Error("private transport details"))
    .mockResolvedValueOnce(new Response("private database details", { status: 500 }))
    .mockResolvedValueOnce(Response.json(null));
  for (let i = 0; i < 3; i++) {
    const response = await enforceRateLimit(request(), "publicChat");
    expect(response?.status).toBe(503);
    expect(await response?.text()).not.toContain("private");
  }
});

it("returns sanitized failure details only when requested by an authenticated admin route", async () => {
  calls.mockResolvedValueOnce(Response.json({ message: "RPC failed" }, { status: 500 }))
    .mockRejectedValueOnce(new Error("transport failed"));
  const databaseFailure = await enforceRateLimit(request(), "profilePublish", undefined, true);
  expect(databaseFailure?.status).toBe(503);
  expect(await databaseFailure?.json()).toMatchObject({ error: "RPC failed" });
  const publicFailure = await enforceRateLimit(request(), "publicChat");
  expect(await publicFailure?.json()).toMatchObject({ error: "This operation is temporarily unavailable. Try again." });
});
