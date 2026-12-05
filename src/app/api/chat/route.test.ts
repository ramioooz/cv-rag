import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { POST } from "./route";
import { newVisitIdentity } from "../../../lib/analytics/visitor";
import { recordUsageEvent } from "../../../lib/analytics/metering";

const { retrieve, answer } = vi.hoisted(() => ({ retrieve: vi.fn(), answer: vi.fn() }));
vi.mock("../../../lib/chat/retrieval", () => ({ retrieveResumeContext: retrieve }));
vi.mock("../../../lib/chat/answer", () => ({ streamResumeAnswer: answer }));

const send = vi.fn();
const valid = JSON.stringify({ messages: [{ role: "user", content: "What did you build?" }] });
const ip = "203.0.113.5";

function request(body = valid) {
  return new Request("https://portfolio.test/api/chat", {
    method: "POST",
    body,
    headers: { "x-portfolio-client-ip": ip },
  });
}

beforeEach(() => {
  vi.stubEnv("NODE_ENV", "development");
  vi.stubEnv("VERCEL", undefined);
  vi.stubEnv("PUBLIC_CHAT_ENABLED", undefined);
  vi.stubEnv("CHAT_TRUSTED_IP_HEADER", "x-portfolio-client-ip");
  vi.stubEnv("IP_HASH_SALT", "test-key-at-least-32-bytes-long!!");
  vi.stubEnv("SUPABASE_URL", "https://example.supabase.co");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "sb_secret_fake");
  vi.stubGlobal("fetch", send.mockReset());
  retrieve.mockReset().mockResolvedValue({ chunks: [], embedding: [], threshold: 0.65, limit: 5 });
  answer.mockReset().mockReturnValue(new Response("stream"));
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it("admits a valid request before retrieving context and streaming", async () => {
  send.mockResolvedValue(Response.json(true));
  const history = [{role:"user",content:"Which projects are listed?"},{role:"assistant",content:"A reporting system."}];
  const result = await POST(request(JSON.stringify({messages:[...history,{role:"user",content:"What did you build?"}]})));
  expect(await result.text()).toBe("stream");
  const [[url, options]] = send.mock.calls;
  expect(new URL(url).pathname).toBe("/rest/v1/rpc/check_rate_limit");
  expect(JSON.parse(options.body)).toEqual({
    p_ip_hash: expect.stringMatching(/^[a-f0-9]{64}$/),
    p_max: 10,
    p_window: "60 seconds",
  });
  expect(options.body).not.toContain(ip);
  expect(send.mock.invocationCallOrder[0]).toBeLessThan(retrieve.mock.invocationCallOrder[0]);
  expect(retrieve).toHaveBeenCalledWith("What did you build?", {history,signal:expect.any(AbortSignal)});
  expect(answer).toHaveBeenCalledWith("What did you build?", history, [], expect.any(AbortSignal), undefined);
});

it("returns 429 without retrieval or generation when the database denies admission", async () => {
  send.mockResolvedValue(Response.json(false));
  expect((await POST(request())).status).toBe(429);
  expect(retrieve).not.toHaveBeenCalled();
  expect(answer).not.toHaveBeenCalled();
});

it("fails closed if the RPC fails or returns an unexpected result", async () => {
  send.mockResolvedValueOnce(new Response("private database details", { status: 500 }))
    .mockResolvedValueOnce(Response.json(null));
  for (let i = 0; i < 2; i++) {
    const response = await POST(request());
    expect(response.status).toBe(503);
    expect(await response.text()).not.toContain("private database details");
  }
  expect(retrieve).not.toHaveBeenCalled();
  expect(answer).not.toHaveBeenCalled();
});

it.each(["{", '{"messages":[]}', JSON.stringify({ messages: [{ role: "user", content: "x".repeat(501) }] })])(
  "rejects invalid input before database or model work",
  async (body) => {
    expect((await POST(request(body))).status).toBe(400);
    expect(send).not.toHaveBeenCalled();
    expect(retrieve).not.toHaveBeenCalled();
    expect(answer).not.toHaveBeenCalled();
  },
);

it("keeps public chat unavailable in production until explicitly enabled", async () => {
  vi.stubEnv("NODE_ENV", "production");
  expect((await POST(request())).status).toBe(503);
  expect(send).not.toHaveBeenCalled();
});

it("requires admission when public chat is enabled in production", async () => {
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("PUBLIC_CHAT_ENABLED", "true");
  send.mockResolvedValue(Response.json(false));
  expect((await POST(request())).status).toBe(429);
  expect(retrieve).not.toHaveBeenCalled();
});

it("attributes public provider work to a valid visitor cookie", async () => {
  const identity = newVisitIdentity();
  send.mockImplementation(async (url: URL) => new URL(url).pathname.endsWith("check_rate_limit")
    ? Response.json(true) : new Response(null, { status: 201 }));
  retrieve.mockImplementation(async () => {
    await recordUsageEvent({ eventType: "embedding_request", provider: "google", model: "gemini-embedding-001",
      outcome: "success", inputTokens: 100, outputTokens: 0 });
    return { chunks: [], embedding: [], threshold: 0.65, limit: 5 };
  });
  const response = await POST(new Request("https://portfolio.test/api/chat", {
    method: "POST", body: valid,
    headers: { "x-portfolio-client-ip": ip, cookie: `portfolio_visitor=${identity.visitorCookie}` },
  }));
  expect(response.status).toBe(200);
  const analytics = send.mock.calls.find(([url]) => new URL(url).pathname.endsWith("portfolio_analytics_events"));
  expect(JSON.parse(String(analytics?.[1]?.body))).toMatchObject({ source: "public", visitor_id: identity.visitorId });
});
