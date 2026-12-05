import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { DELETE, POST } from "./route";

vi.mock("server-only", () => ({}));

const endpoint = "https://portfolio.example/api/analytics/visit";
let calls: { path: string; body: unknown }[];

function request(pageKey: string, headers: Record<string, string> = {}) {
  return new NextRequest(endpoint, {
    method: "POST",
    headers: { origin: "https://portfolio.example", "user-agent": "Mozilla/5.0", "x-vercel-forwarded-for": "203.0.113.4", ...headers },
    body: JSON.stringify({ pageKey }),
  });
}

beforeEach(() => {
  calls = [];
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("VERCEL", "1");
  vi.stubEnv("IP_HASH_SALT", "test-secret-with-at-least-thirty-two-bytes");
  vi.stubEnv("SUPABASE_URL", "https://example.supabase.co");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "sb_secret_fake");
  vi.stubGlobal("fetch", async (url: URL, options: RequestInit) => {
    const path = url.pathname;
    calls.push({ path, body: JSON.parse(String(options.body)) });
    if (path.endsWith("check_rate_limit")) return Response.json(true);
    return new Response(null, { status: 201 });
  });
});

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

it("records public page views and renews anonymous cookies", async () => {
  const response = await POST(request("projects"));
  expect(response.status).toBe(204);
  expect(response.headers.get("set-cookie")).toContain("portfolio_visitor=");
  expect(calls.at(-1)?.path).toBe("/rest/v1/portfolio_analytics_events");
  expect(calls.at(-1)?.body).toMatchObject({ event_type: "page_view", source: "public", page_key: "projects" });
});

it.each([
  ["local development", () => { vi.stubEnv("NODE_ENV", "development"); return request("home"); }],
  ["known crawler", () => request("home", { "user-agent": "Googlebot/2.1" })],
  ["privacy signal", () => request("home", { "sec-gpc": "1" })],
])("does not collect %s", async (_name, makeRequest) => {
  expect((await POST(makeRequest())).status).toBe(204);
  expect(calls).toHaveLength(0);
});

it("clears tracking cookies when a visitor withdraws permission", async () => {
  const response = await DELETE(new NextRequest(endpoint, {
    method: "DELETE", headers: { origin: "https://portfolio.example" },
  }));
  expect(response.status).toBe(204);
  expect(response.headers.get("set-cookie")).toContain("portfolio_visitor=;");
  expect(response.headers.get("set-cookie")).toContain("portfolio_session=;");
  expect(calls).toHaveLength(0);
});

it.each([
  ["other", {}],
  ["admin", {}],
  ["home", { origin: "https://other.example" }],
])("rejects disallowed page or origin", async (pageKey, headers) => {
  expect((await POST(request(pageKey, headers))).status).toBe(400);
  expect(calls).toHaveLength(0);
});
