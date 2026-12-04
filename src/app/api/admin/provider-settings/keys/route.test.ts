import { NextRequest } from "next/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createSession } from "../../../../../lib/admin/session";

const { supabaseRequest } = vi.hoisted(() => ({ supabaseRequest: vi.fn() }));
vi.mock("../../../../../lib/supabase/server", () => ({ supabaseRequest }));

import { DELETE } from "./route";

const secret = "test-session-secret-with-over-32-bytes";
function request(body: unknown, authorized = true) {
  vi.stubEnv("ADMIN_SESSION_SECRET", secret);
  return new NextRequest("https://portfolio.test/api/admin/provider-settings/keys", {
    method: "DELETE",
    headers: {
      origin: "https://portfolio.test",
      "content-type": "application/json",
      ...(authorized && { cookie: `admin_session=${createSession(secret)}` }),
    },
    body: JSON.stringify(body),
  });
}

beforeEach(() => supabaseRequest.mockReset());
afterEach(() => { vi.unstubAllEnvs(); vi.resetAllMocks(); });

it("requires administrator authentication and the confirmation phrase", async () => {
  expect((await DELETE(request({ confirmation: "Confirm" }, false))).status).toBe(401);
  expect((await DELETE(request({ confirmation: "DELETE KEYS" }))).status).toBe(400);
  expect(supabaseRequest).not.toHaveBeenCalled();
});

it("deletes saved provider keys after the administrator confirms", async () => {
  supabaseRequest.mockResolvedValue(Response.json(true));

  const response = await DELETE(request({ confirmation: "confirm" }));

  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ deleted: true });
  expect(supabaseRequest).toHaveBeenCalledWith("/rest/v1/rpc/delete_saved_ai_provider_keys", expect.objectContaining({ method: "POST" }));
});

it("returns the safe database error when the deletion RPC is unavailable", async () => {
  supabaseRequest.mockResolvedValue(Response.json({
    code: "PGRST202",
    message: "Could not find the function public.delete_saved_ai_provider_keys in the schema cache.",
  }, { status: 404 }));

  const response = await DELETE(request({ confirmation: "confirm" }));

  expect(response.status).toBe(503);
  expect(await response.json()).toEqual({
    error: "Could not find the function public.delete_saved_ai_provider_keys in the schema cache.",
  });
});
