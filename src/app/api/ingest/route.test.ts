import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { POST } from "./route";
import { NextRequest } from "next/server";
import { POST as upload } from "../admin/resume/upload/route";
import { createSession } from "../../../lib/admin/session";

vi.mock("../../../lib/admin/provider-readiness", () => ({
  getProviderSetupReadiness: async () => ({ chat: true, embedding: true, ready: true }),
}));
vi.mock("../../../lib/resume/pdf", () => ({
  extractResumeChunks: async (bytes: Uint8Array) => {
    structuredClone(bytes, { transfer: [bytes.buffer] });
    return { chunks: [{ content: "Skills", metadata: { page: 1, slug: "skills-1" } }], redactions: [] };
  },
}));

vi.mock("../../../lib/resume/pii-settings", () => ({ getEffectivePiiRedaction: async () => false }));

const send = vi.fn();

function request(path: string, secret = "test-admin-secret") {
  return new Request("https://portfolio.test/api/ingest", {
    method: "POST",
    headers: { "x-admin-secret": secret, "Content-Type": "application/json" },
    body: JSON.stringify({ path }),
  });
}

beforeEach(() => {
  vi.stubEnv("NODE_ENV", "development");
  vi.stubEnv("VERCEL", undefined);
  vi.stubEnv("CHAT_TRUSTED_IP_HEADER", undefined);
  vi.stubEnv("IP_HASH_SALT", "test-hashing-secret-at-least-32-bytes");
  send.mockReset();
  vi.stubGlobal("fetch", (url: URL, options: RequestInit) => url.pathname.endsWith("/check_rate_limit")
    ? Promise.resolve(Response.json(true)) : send(url, options));
  vi.stubEnv("ADMIN_SECRET", "test-admin-secret");
  vi.stubEnv("SUPABASE_URL", "https://example.supabase.co");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "sb_secret_fake");
});

afterEach(() => vi.unstubAllEnvs());
afterEach(() => vi.unstubAllGlobals());

it("rejects a bad secret before contacting storage", async () => {
  expect((await POST(request("resume.pdf", "wrong"))).status).toBe(401);
  expect(send).not.toHaveBeenCalled();
});

it.each(["../resume.pdf", "x/%2e%2e/resume.pdf", "/resume.pdf", "resume.txt"])(
  "rejects invalid storage path %s",
  async (path) => {
    expect((await POST(request(path))).status).toBe(400);
    expect(send).not.toHaveBeenCalled();
  },
);

it("prepares a private object and returns its preview without publishing", async () => {
  send
    .mockResolvedValueOnce(new Response(null, { status: 201 }))
    .mockResolvedValueOnce(new Response("%PDF-1.4", { headers: { "Content-Type": "application/pdf" } }))
    .mockResolvedValueOnce(Response.json({ expectedActiveIngestionId: null }));
  const result = await POST(request("imports/resume.pdf"));
  expect(result.status).toBe(201);
  const attempt = JSON.parse(send.mock.calls[0][1].body);
  expect(attempt).toMatchObject({ filename: "resume.pdf", storage_path: "imports/resume.pdf" });
  expect(await result.json()).toEqual({
    ingestionId: attempt.id,
    expectedActiveIngestionId: null,
    piiRedactionEnabled: false,
    redactions: [],
    chunks: [{ content: "Skills", metadata: { page: 1, slug: "skills-1" } }],
  });
  expect(send.mock.calls.map(([url]) => new URL(url).pathname)).toEqual([
    "/rest/v1/ingestion_attempts",
    "/storage/v1/object/authenticated/resumes/imports/resume.pdf",
    "/rest/v1/rpc/complete_resume_preparation",
  ]);
  expect(JSON.parse(send.mock.calls[2][1].body).p_ingestion_id).toBe(attempt.id);
});

it("rejects non-PDF bytes before writing a preview", async () => {
  send
    .mockResolvedValueOnce(new Response(null, { status: 201 }))
    .mockResolvedValueOnce(new Response("not a PDF", { headers: { "Content-Type": "application/pdf" } }))
    .mockResolvedValueOnce(new Response(null, { status: 204 }));
  expect((await POST(request("resume.pdf"))).status).toBe(415);
  expect(new URL(send.mock.calls[2][0]).pathname).toBe("/rest/v1/rpc/record_resume_ingestion_failure");
  expect(JSON.parse(send.mock.calls[2][1].body).p_phase).toBe("preparation");
});

function uploadRequest(origin: string, body: string | Uint8Array<ArrayBuffer>) {
  const sessionSecret = "test-session-secret-with-over-32-bytes";
  vi.stubEnv("ADMIN_SESSION_SECRET", sessionSecret);
  return new NextRequest("https://portfolio.test/api/admin/resume/upload?filename=resume.pdf", {
    method: "POST",
    headers: {
      origin,
      cookie: `admin_session=${createSession(sessionSecret)}`,
      "content-type": "application/pdf",
    },
    body,
  });
}

it("rejects a cross-origin admin upload", async () => {
  expect((await upload(uploadRequest("https://other.test", "%PDF-1.4"))).status).toBe(403);
  expect(send).not.toHaveBeenCalled();
});

it("rejects an oversized upload before contacting storage", async () => {
  const bytes = new Uint8Array(4 * 1024 * 1024 + 1);
  expect((await upload(uploadRequest("https://portfolio.test", bytes))).status).toBe(413);
  expect(send).not.toHaveBeenCalled();
});

it("uploads the original PDF bytes even when the parser transfers its input", async () => {
  send
    .mockResolvedValueOnce(new Response(null, { status: 201 }))
    .mockImplementationOnce(async (_url, init) => {
      expect(new TextDecoder().decode(init.body)).toBe("%PDF-1.4");
      expect(new URL(_url).pathname).toMatch(/^\/storage\/v1\/object\/resumes\/[a-f0-9-]+\.pdf$/);
      return Response.json({});
    })
    .mockResolvedValueOnce(Response.json({ expectedActiveIngestionId: null }));
  expect((await upload(uploadRequest("https://portfolio.test", "%PDF-1.4"))).status).toBe(201);
});

it("rejects malformed JSON before contacting storage", async () => {
  const malformed = new Request("https://portfolio.test/api/ingest", {
    method: "POST",
    headers: { "x-admin-secret": "test-admin-secret", "Content-Type": "application/json" },
    body: '{"path":',
  });
  expect((await POST(malformed)).status).toBe(400);
  expect(send).not.toHaveBeenCalled();
});

it("rejects the wrong upload media type even when the file has a PDF name", async () => {
  const valid = uploadRequest("https://portfolio.test", "%PDF-1.4");
  const headers = new Headers(valid.headers);
  headers.set("content-type", "text/plain");
  const wrongType = new NextRequest(valid.url, { method: "POST", headers, body: "%PDF-1.4" });
  expect((await upload(wrongType)).status).toBe(415);
  expect(send).not.toHaveBeenCalled();
});

it("reports a storage failure without trying to stage a preview", async () => {
  send
    .mockResolvedValueOnce(new Response(null, { status: 201 }))
    .mockResolvedValueOnce(new Response("private storage details", { status: 500 }))
    .mockResolvedValueOnce(new Response(null, { status: 204 }));
  const result = await upload(uploadRequest("https://portfolio.test", "%PDF-1.4"));
  expect(result.status).toBe(502);
  expect(await result.json()).toEqual({ error: "private storage details" });
  expect(send.mock.calls.map(([url]) => new URL(url).pathname)).not.toContain("/rest/v1/rpc/complete_resume_preparation");
  expect(send.mock.calls[2][1].body).not.toContain("private storage details");
});
