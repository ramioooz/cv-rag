import { NextRequest } from "next/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createSession } from "../../../../../lib/admin/session";

const { clearProviderSecrets } = vi.hoisted(() => ({ clearProviderSecrets: vi.fn() }));
vi.mock("../../../../../lib/ai/provider-secrets", () => ({ clearProviderSecrets }));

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

beforeEach(() => clearProviderSecrets.mockReset());
afterEach(() => { vi.unstubAllEnvs(); vi.resetAllMocks(); });

it("requires administrator authentication and the explicit key deletion phrase", async () => {
  expect((await DELETE(request({ confirmation: "DELETE KEYS" }, false))).status).toBe(401);
  expect((await DELETE(request({ confirmation: "Confirm" }))).status).toBe(400);
  expect(clearProviderSecrets).not.toHaveBeenCalled();
});

it("deletes saved provider keys after the administrator confirms", async () => {
  clearProviderSecrets.mockResolvedValue(undefined);

  const response = await DELETE(request({ confirmation: "DELETE KEYS" }));

  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ deleted: true });
  expect(clearProviderSecrets).toHaveBeenCalledOnce();
});
