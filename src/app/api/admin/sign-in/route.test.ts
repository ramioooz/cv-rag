import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "./route";

const url = "https://portfolio.example/api/admin/sign-in";

function request(password: string, origin = "https://portfolio.example", next?: string) {
  const form = new URLSearchParams({ password });
  const requestUrl = new URL(url);
  if (next !== undefined) requestUrl.searchParams.set("next", next);
  return new Request(requestUrl, {
    method: "POST",
    headers: { origin, "content-type": "application/x-www-form-urlencoded" },
    body: form,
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
    fetchMock.mockImplementation(async () => Response.json(true));
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("rejects cross-origin requests before spending a login attempt", async () => {
    expect((await POST(request("test-password", "https://other.example"))).status).toBe(403);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects sign-in bodies larger than 1 KiB before parsing them", async () => {
    const response = await POST(new Request(url, {
      method: "POST",
      headers: { origin: "https://portfolio.example", "content-type": "application/x-www-form-urlencoded" },
      body: `password=${"x".repeat(1025 - "password=".length)}`,
    }));
    expect(response.status).toBe(413);
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("rejects passwords longer than 64 characters", async () => {
    const longPassword = "x".repeat(65);
    vi.stubEnv("ADMIN_SECRET", longPassword);

    const response = await POST(request(longPassword));

    expect(response.headers.get("location")).toBe(
      "https://portfolio.example/admin/sign-in?next=%2Fadmin&error=invalid",
    );
  });

  it("checks the limiter before issuing a secure session cookie", async () => {
    const response = await POST(request("test-password"));
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(response.status).toBe(303);
    expect(response.headers.get("set-cookie")).toMatch(/HttpOnly/i);
    expect(response.headers.get("set-cookie")).toMatch(/Secure/i);
    expect(response.headers.get("set-cookie")).toMatch(/SameSite=Strict/i);
    expect(response.headers.get("location")).toBe("https://portfolio.example/admin");
  });

  it("returns to approved local admin routes and rejects external destinations", async () => {
    const localResponse = await POST(request("test-password", "https://portfolio.example", "/admin/system-settings"));
    expect(localResponse.headers.get("location")).toBe("https://portfolio.example/admin/system-settings");

    const wizardResponse = await POST(request("test-password", "https://portfolio.example", "/admin/rag-wizard"));
    expect(wizardResponse.headers.get("location")).toBe("https://portfolio.example/admin/rag-wizard");

    const externalResponse = await POST(request("test-password", "https://portfolio.example", "https://other.example/path"));
    expect(externalResponse.headers.get("location")).toBe("https://portfolio.example/admin");

    const malformedResponse = await POST(request("test-password", "https://portfolio.example", "/outside/../admin/system-settings"));
    expect(malformedResponse.headers.get("location")).toBe("https://portfolio.example/admin");
  });

  it("returns failed sign-in attempts to the sign-in page with a safe error code", async () => {
    const invalidResponse = await POST(request("wrong", "https://portfolio.example", "/admin/system-settings"));
    expect(invalidResponse.status).toBe(303);
    expect(invalidResponse.headers.get("location")).toBe(
      "https://portfolio.example/admin/sign-in?next=%2Fadmin%2Fsystem-settings&error=invalid",
    );

    fetchMock.mockResolvedValueOnce(Response.json(false));
    const limitedResponse = await POST(request("test-password"));
    expect(limitedResponse.status).toBe(303);
    expect(limitedResponse.headers.get("location")).toBe(
      "https://portfolio.example/admin/sign-in?next=%2Fadmin&error=rate-limited",
    );
    expect(limitedResponse.headers.get("retry-after")).toBe("300");

    fetchMock.mockRejectedValueOnce(new Error("offline"));
    const unavailableResponse = await POST(request("test-password"));
    expect(unavailableResponse.status).toBe(303);
    expect(unavailableResponse.headers.get("location")).toBe(
      "https://portfolio.example/admin/sign-in?next=%2Fadmin&error=unavailable",
    );
  });
});
