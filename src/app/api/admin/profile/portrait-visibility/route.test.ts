import { NextRequest } from "next/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createSession } from "../../../../../lib/admin/session";
import { POST } from "./route";

vi.mock("server-only", () => ({}));

const id = "11111111-1111-4111-8111-111111111111";
const secret = "test-session-secret-with-over-32-bytes";
const send = vi.fn();

function request(body: unknown, authorized = true, origin = "https://portfolio.test") {
  return new NextRequest("https://portfolio.test/api/admin/profile/portrait-visibility", {
    method: "POST",
    headers: {
      origin,
      "content-type": "application/json",
      ...(authorized && { cookie: `admin_session=${createSession(secret)}` }),
    },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  vi.stubEnv("NODE_ENV", "development");
  vi.stubEnv("VERCEL", undefined);
  vi.stubEnv("CHAT_TRUSTED_IP_HEADER", undefined);
  vi.stubEnv("IP_HASH_SALT", "test-hashing-secret-at-least-32-bytes");
  vi.stubEnv("ADMIN_SESSION_SECRET", secret);
  vi.stubEnv("SUPABASE_URL", "https://example.supabase.co");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "sb_secret_fake");
  send.mockReset();
  vi.stubGlobal("fetch", (url: URL, options: RequestInit) => url.pathname.endsWith("/check_rate_limit")
    ? Promise.resolve(Response.json(true)) : send(url, options));
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it("requires administrator authentication", async () => {
  expect((await POST(request({ ingestionId: id, visible: true }, false))).status).toBe(401);
  expect(send).not.toHaveBeenCalled();
});

it.each([{ ingestionId: "bad-id", visible: true }, { ingestionId: id, visible: "true" }, null])
  ("rejects malformed visibility requests %j", async (body) => {
    expect((await POST(request(body))).status).toBe(400);
    expect(send).not.toHaveBeenCalled();
  });

it.each([true, false])("saves public photo visibility %s for the active profile", async (visible) => {
  send.mockResolvedValue(new Response(null, { status: 204 }));
  const result = await POST(request({ ingestionId: id, visible }));
  expect(result.status).toBe(200);
  expect(await result.json()).toEqual({ visible });
  const [url, options] = send.mock.calls[0];
  expect(url.pathname).toBe("/rest/v1/rpc/set_active_portfolio_portrait_visibility");
  expect(JSON.parse(options.body)).toEqual({ p_ingestion_id: id, p_visible: visible });
});

it("reports a conflict if the active profile changed", async () => {
  send.mockResolvedValue(new Response(null, { status: 409 }));
  const result = await POST(request({ ingestionId: id, visible: true }));
  expect(result.status).toBe(409);
  expect(await result.json()).toMatchObject({ error: expect.stringContaining("active profile changed") });
});
