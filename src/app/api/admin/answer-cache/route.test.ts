import { afterEach, expect, it, vi } from "vitest";
import { GET, PATCH } from "./route";

vi.mock("../../../../lib/admin/access", () => ({ requireAdmin: () => null }));
vi.mock("../../../../lib/chat/answer-cache-settings", () => ({ readAnswerCacheEnabled: async () => true }));
const send = vi.fn();
vi.mock("../../../../lib/supabase/server", () => ({ supabaseRequest: (...args: unknown[]) => send(...args) }));

afterEach(() => send.mockReset());

it("reads the active cache setting", async () => {
  const response = await GET({} as never);
  expect(await response.json()).toEqual({ enabled: true });
});

it("persists a boolean cache setting", async () => {
  send.mockResolvedValue(new Response(null, { status: 204 }));
  const response = await PATCH(new Request("http://localhost", { method: "PATCH", body: JSON.stringify({ enabled: false }) }) as never);
  expect(await response.json()).toEqual({ enabled: false });
  expect(JSON.parse(send.mock.calls[0][1].body)).toEqual({ id: true, enabled: false });
});

it("rejects malformed settings", async () => {
  const response = await PATCH(new Request("http://localhost", { method: "PATCH", body: JSON.stringify({ enabled: "false" }) }) as never);
  expect(response.status).toBe(400);
  expect(send).not.toHaveBeenCalled();
});
