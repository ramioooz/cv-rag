import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSession } from "../../../../lib/admin/session";
import { POST } from "./route";

const origin = "https://portfolio.example";
const secret = "example-session-secret-with-at-least-32-bytes";

function request(token?: string, requestOrigin = origin) {
  const headers = new Headers({ origin: requestOrigin });
  if (token) headers.set("cookie", `admin_session=${token}`);
  return new NextRequest(`${origin}/api/admin/sign-out`, { method: "POST", headers });
}

describe("admin sign-out", () => {
  beforeEach(() => vi.stubEnv("ADMIN_SESSION_SECRET", secret));
  afterEach(() => vi.unstubAllEnvs());

  it("rejects missing, invalid, and expired sessions", async () => {
    for (const token of [undefined, "invalid", createSession(secret, 100)]) {
      expect((await POST(request(token))).status).toBe(401);
    }
  });

  it("rejects cross-origin requests even with a valid session", async () => {
    expect((await POST(request(createSession(secret), "https://other.example"))).status).toBe(403);
  });

  it("expires the browser cookie and redirects to sign-in", async () => {
    const response = await POST(request(createSession(secret)));
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe(`${origin}/admin/sign-in`);
    expect(response.headers.get("set-cookie")).toMatch(/admin_session=;.*Max-Age=0/i);
    for (const attribute of ["HttpOnly", "Secure", "SameSite=Strict"]) {
      expect(response.headers.get("set-cookie")?.toLowerCase()).toContain(attribute.toLowerCase());
    }
  });
});
