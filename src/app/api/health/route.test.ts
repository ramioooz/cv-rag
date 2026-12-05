import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { GET as live } from "./live/route";
import { GET as ready } from "./ready/route";
import { POST as prune } from "../maintenance/prune-rate-limits/route";
import { POST as legacyPrune } from "../keep-alive/route";

const send = vi.fn();
const healthRequest = () => new Request("https://portfolio.test/api/health/ready");
const maintenanceRequest = (token = "maintenance-test-secret") => new Request(
  "https://portfolio.test/api/maintenance/prune-rate-limits", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
  },
);

beforeEach(() => {
  vi.stubEnv("NODE_ENV", "development");
  vi.stubEnv("VERCEL", undefined);
  vi.stubEnv("CHAT_TRUSTED_IP_HEADER", undefined);
  vi.stubEnv("IP_HASH_SALT", "test-hashing-secret-at-least-32-bytes");
  vi.stubEnv("SUPABASE_URL", "https://database.example");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "sb_secret_test");
  vi.stubEnv("KEEP_ALIVE_SECRET", "maintenance-test-secret");
  vi.stubEnv("RATE_LIMIT_RETENTION_DAYS", "");
  vi.stubEnv("ANALYTICS_RETENTION_DAYS", "");
  send.mockReset();
  vi.stubGlobal("fetch", (url: URL, options: RequestInit) => url.pathname.endsWith("/check_rate_limit")
    ? Promise.resolve(Response.json(true)) : send(url, options));
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it("reports fresh liveness without database configuration or provider calls", async () => {
  vi.stubEnv("SUPABASE_URL", "");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");
  const response = await live();
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ status: "ok" });
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(send).not.toHaveBeenCalled();
});

it("checks database readiness through a bounded read-only request", async () => {
  send.mockResolvedValue(new Response(null, { status: 200 }));
  const response = await ready(healthRequest());
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ status: "ready" });
  expect(response.headers.get("cache-control")).toBe("no-store");
  const [url, options] = send.mock.calls[0];
  expect(url.pathname + url.search).toBe("/rest/v1/ingestion_attempts?select=id&limit=1");
  expect(options.method).toBe("HEAD");
  expect(options.signal).toBeInstanceOf(AbortSignal);
});

it("reports unavailable readiness without exposing database or transport errors", async () => {
  send.mockResolvedValueOnce(new Response("private database details", { status: 503 }));
  send.mockRejectedValueOnce(new Error("private transport details"));
  for (let attempt = 0; attempt < 2; attempt++) {
    const response = await ready(healthRequest());
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ status: "unavailable" });
    expect(response.headers.get("cache-control")).toBe("no-store");
  }
  vi.stubEnv("SUPABASE_URL", "");
  expect((await ready(healthRequest())).status).toBe(503);
});

it("protects pruning and preserves the old authenticated maintenance entry point", async () => {
  expect((await prune(maintenanceRequest("wrong"))).status).toBe(401);
  expect((await legacyPrune(maintenanceRequest("wrong"))).status).toBe(401);
  expect(send).not.toHaveBeenCalled();
  send.mockImplementation(async (url, options) => {
    expect(["/rest/v1/rpc/prune_rate_limits", "/rest/v1/rpc/prune_portfolio_analytics"])
      .toContain(url.pathname);
    expect(options.method).toBe("POST");
    expect(JSON.parse(options.body)).toEqual({
      p_retention_days: url.pathname.endsWith("prune_portfolio_analytics") ? 90 : 7,
    });
    return Response.json(url.pathname.endsWith("prune_portfolio_analytics") ? 2 : 3);
  });
  for (const handler of [prune, legacyPrune]) {
    const response = await handler(maintenanceRequest());
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ deleted: 3, analyticsDeleted: 2 });
  }
});

it("reports maintenance unavailable when analytics pruning fails", async () => {
  send.mockResolvedValueOnce(Response.json(3));
  send.mockResolvedValueOnce(new Response("database details", { status: 503 }));
  const response = await prune(maintenanceRequest());
  expect(response.status).toBe(503);
  expect(await response.json()).toEqual({ error: "Maintenance is unavailable. Try again." });
  expect(send).toHaveBeenCalledTimes(2);
});
