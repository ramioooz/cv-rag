import { NextRequest } from "next/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createSession } from "../../../../../lib/admin/session";
import { GET, POST } from "./route";

vi.mock("server-only", () => ({}));

const id = "11111111-1111-4111-8111-111111111111";
const secret = "test-session-secret-with-over-32-bytes";
const send = vi.fn();

function request(body?: unknown, authorized = true, origin = "https://portfolio.test") {
  return new NextRequest("https://portfolio.test/api/admin/resume/download", {
    method: body === undefined ? "GET" : "POST",
    headers: {
      origin,
      ...(authorized && { cookie: `admin_session=${createSession(secret)}` }),
    },
    ...(body !== undefined && { body: JSON.stringify(body) }),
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

it("requires authentication and same-origin consent changes", async () => {
  expect((await GET(request(undefined, false))).status).toBe(401);
  expect((await POST(request({ ingestionId: id, approved: true }, false))).status).toBe(401);
  expect((await POST(request({ ingestionId: id, approved: true }, true, "https://other.test"))).status).toBe(403);
  expect(send).not.toHaveBeenCalled();
});

it.each([true, false])("saves explicit consent %s for the selected active resume", async (approved) => {
  send.mockResolvedValue(new Response(null, { status: 204 }));
  const result = await POST(request({ ingestionId: id, approved }));
  expect(result.status).toBe(200);
  expect(await result.json()).toEqual({ approved });
  expect(result.headers.get("cache-control")).toContain("no-store");
  const [url, options] = send.mock.calls[0];
  expect(url.pathname).toBe("/rest/v1/rpc/set_resume_download_consent");
  expect(JSON.parse(options.body)).toEqual({ p_ingestion_id: id, p_approved: approved });
});

it.each([
  { ingestionId: id }, { ingestionId: id, approved: "true" },
  { ingestionId: "bad-id", approved: true }, null,
])("rejects malformed consent %j before changing storage", async (body) => {
  expect((await POST(request(body))).status).toBe(400);
  expect(send).not.toHaveBeenCalled();
});

it("rejects oversized consent requests", async () => {
  expect((await POST(request({ ingestionId: id, approved: true, padding: "x".repeat(4096) }))).status).toBe(413);
  expect(send).not.toHaveBeenCalled();
});

it("reports a conflict when the active resume was replaced", async () => {
  send.mockResolvedValue(new Response(null, { status: 409 }));
  expect((await POST(request({ ingestionId: id, approved: true }))).status).toBe(409);
});

it("returns only safe active metadata to the editor", async () => {
  send.mockResolvedValue(Response.json({ activeResumeId: id, filename: "resume.pdf", storagePath: "private/resume.pdf", approved: false }));
  const result = await GET(request());
  expect(await result.json()).toEqual({ activeResumeId: id, filename: "resume.pdf", approved: false });
});

it("shows administrator-safe details for CV access failures", async () => {
  send.mockRejectedValue(new Error("private connection details"));
  const result = await POST(request({ ingestionId: id, approved: true }));
  expect(result.status).toBe(503);
  expect((await result.json()).error).toBe("private connection details");
});
