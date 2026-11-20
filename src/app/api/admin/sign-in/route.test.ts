import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "./route";

const url = "https://portfolio.example/api/admin/sign-in";

function request(password: string, origin = "https://portfolio.example") {
  return new Request(url, {
    method: "POST",
    headers: { origin },
    body: new URLSearchParams({ password }),
  });
}

describe("admin sign-in", () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("VERCEL", undefined);
    vi.stubEnv("CHAT_TRUSTED_IP_HEADER", undefined);
    vi.stubEnv("IP_HASH_SALT", "test-hashing-secret-at-least-32-bytes");
    vi.stubEnv("ADMIN_SECRET", "test-password");
    vi.stubEnv("ADMIN_SESSION_SECRET", "example-session-secret-with-at-least-32-bytes");
    vi.stubEnv("SUPABASE_URL", "https://database.example");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "test-server-key");
    vi.stubGlobal("fetch", fetchMock);
    fetchMock.mockReset();
    fetchMock.mockResolvedValue(Response.json(true));
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("rejects cross-origin requests before spending a login attempt", async () => {
    expect((await POST(request("test-password", "https://other.example"))).status).toBe(403);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("checks the limiter before issuing a secure session cookie", async () => {
    const response = await POST(request("test-password"));
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(response.status).toBe(303);
    expect(response.headers.get("set-cookie")).toMatch(/HttpOnly/i);
    expect(response.headers.get("set-cookie")).toMatch(/Secure/i);
    expect(response.headers.get("set-cookie")).toMatch(/SameSite=Strict/i);
  });

  it("rejects incorrect passwords and fails closed when the limiter rejects or fails", async () => {
    expect((await POST(request("wrong"))).status).toBe(401);
    fetchMock.mockResolvedValueOnce(Response.json(false));
    expect((await POST(request("test-password"))).status).toBe(429);
    fetchMock.mockRejectedValueOnce(new Error("offline"));
    expect((await POST(request("test-password"))).status).toBe(503);
  });
});
