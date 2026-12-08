import { NextRequest } from "next/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createSession } from "../../../../lib/admin/session";
import { GET, PATCH } from "./route";

const { supabaseRequest, revalidateTag, revalidatePath } = vi.hoisted(() => ({
  supabaseRequest: vi.fn(), revalidateTag: vi.fn(), revalidatePath: vi.fn(),
}));
vi.mock("../../../../lib/supabase/server", () => ({ supabaseRequest }));
vi.mock("next/cache", () => ({ unstable_cache: (fn: unknown) => fn, revalidateTag, revalidatePath }));
const secret = "typography-test-secret-at-least-32-bytes";
function request(method: "GET" | "PATCH", body?: unknown, authorized = true, origin = "https://portfolio.test") {
  return new NextRequest("https://portfolio.test/api/admin/typography", {
    method, headers: { origin, ...(authorized ? { cookie: `admin_session=${createSession(secret)}` } : {}) },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}
beforeEach(() => { vi.stubEnv("ADMIN_SESSION_SECRET", secret); vi.stubEnv("APP_ORIGIN", "https://portfolio.test"); vi.resetAllMocks(); });
afterEach(() => vi.unstubAllEnvs());

it("protects reads and writes, including cross-origin writes", async () => {
  expect((await GET(request("GET", undefined, false))).status).toBe(401);
  expect((await PATCH(request("PATCH", { preset: "technical" }, false))).status).toBe(401);
  expect((await PATCH(request("PATCH", { preset: "technical" }, true, "https://other.test"))).status).toBe(403);
  expect(supabaseRequest).not.toHaveBeenCalled();
});
it("defaults an unconfigured installation to technical", async () => {
  supabaseRequest.mockResolvedValue(Response.json([]));
  expect(await (await GET(request("GET"))).json()).toEqual({ preset: "technical" });
});
it.each(["technical", "editorial"])("persists and returns the %s preset", async preset => {
  supabaseRequest.mockResolvedValueOnce(new Response(null, { status: 204 }));
  const response = await PATCH(request("PATCH", { preset }));
  expect(response.status).toBe(200);
  expect(JSON.parse(supabaseRequest.mock.calls[0][1].body)).toEqual({ id: true, preset });
  expect(revalidateTag).toHaveBeenCalledWith("site-typography", { expire: 0 });
  expect(revalidatePath).toHaveBeenCalledWith("/", "layout");
  supabaseRequest.mockResolvedValueOnce(Response.json([{ preset }]));
  expect(await (await GET(request("GET"))).json()).toEqual({ preset });
});
it.each([null, {}, { preset: "unknown" }, { preset: "technical", extra: 1 }])("rejects invalid settings %j", async body => {
  expect((await PATCH(request("PATCH", body))).status).toBe(400);
  expect(supabaseRequest).not.toHaveBeenCalled();
});
it("reports storage failures without claiming a save or invalidating the cache", async () => {
  supabaseRequest.mockResolvedValue(new Response("unavailable", { status: 503 }));
  expect((await PATCH(request("PATCH", { preset: "technical" }))).status).toBe(503);
  expect(revalidateTag).not.toHaveBeenCalled();
  expect((await GET(request("GET"))).status).toBe(503);
});
