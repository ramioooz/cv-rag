import { NextRequest } from "next/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { GET } from "./route";

vi.mock("server-only", () => ({}));

const id = "11111111-1111-4111-8111-111111111111";
const other = "22222222-2222-4222-8222-222222222222";
const pdf = "%PDF-1.4\nOriginal contact: public@example.com\n%%EOF";
const send = vi.fn();
const active = { activeResumeId: id, filename: "original.pdf", storagePath: "private/original.pdf", approved: true };
const request = (query = "") => new NextRequest("https://portfolio.test/api/resume/download" + query);

beforeEach(() => {
  vi.stubEnv("SUPABASE_URL", "https://example.supabase.co");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "sb_secret_fake");
  vi.stubGlobal("fetch", send.mockReset());
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it.each([null, { ...active, approved: false }])("denies unavailable or unapproved downloads without reading storage", async (state) => {
  send.mockResolvedValue(Response.json(state));
  const result = await GET(request());
  expect(result.status).toBe(404);
  expect(result.headers.get("cache-control")).toContain("no-store");
  expect(send).toHaveBeenCalledTimes(1);
});

it("serves the exact approved original PDF as an uncached attachment", async () => {
  send.mockResolvedValueOnce(Response.json(active))
    .mockResolvedValueOnce(new Response(pdf))
    .mockResolvedValueOnce(Response.json(active));
  const result = await GET(request());
  expect(result.status).toBe(200);
  expect(await result.text()).toBe(pdf);
  expect(result.headers.get("content-type")).toBe("application/pdf");
  expect(result.headers.get("content-disposition")).toBe('attachment; filename="resume.pdf"');
  expect(result.headers.get("cache-control")).toContain("no-store");
  expect(result.headers.get("x-content-type-options")).toBe("nosniff");
  expect(send.mock.calls[1][0].pathname).toBe("/storage/v1/object/authenticated/resumes/private/original.pdf");
  expect(send.mock.calls[1][1].headers.get("apikey")).toBe("sb_secret_fake");
});

it("stops subsequent downloads after consent is revoked", async () => {
  send.mockResolvedValue(Response.json({ ...active, approved: false }));
  expect((await GET(request())).status).toBe(404);
  expect(send).toHaveBeenCalledTimes(1);
});

it("does not reuse approval after replacing the active PDF", async () => {
  send.mockResolvedValue(Response.json({ ...active, activeResumeId: other, approved: false }));
  expect((await GET(request())).status).toBe(404);
  expect(send).toHaveBeenCalledTimes(1);
});

it("rejects a download link for an older resume even when the replacement is approved", async () => {
  send.mockResolvedValue(Response.json({ ...active, activeResumeId: other }));
  expect((await GET(request(`?ingestionId=${id}`))).status).toBe(404);
  expect(send).toHaveBeenCalledTimes(1);
});

it.each([
  { ...active, approved: false },
  { ...active, activeResumeId: other },
  { ...active, storagePath: "replacement.pdf" },
  null,
])("withholds bytes if approval or the active file changes during storage access", async (updated) => {
  send.mockResolvedValueOnce(Response.json(active))
    .mockResolvedValueOnce(new Response(pdf))
    .mockResolvedValueOnce(Response.json(updated));
  const result = await GET(request());
  expect(result.status).toBe(404);
  expect(await result.text()).not.toContain("Original contact");
});

it.each(["../private.pdf", "/private.pdf", "private/../resume.pdf", "private/resume.pdf?token=secret"])("rejects unsafe storage paths %s", async (storagePath) => {
  send.mockResolvedValue(Response.json({ ...active, storagePath }));
  expect((await GET(request())).status).toBe(503);
  expect(send).toHaveBeenCalledTimes(1);
});

it("does not serve oversized files or non-PDF content", async () => {
  send.mockResolvedValueOnce(Response.json(active))
    .mockResolvedValueOnce(new Response(new Uint8Array(4 * 1024 * 1024 + 1)));
  expect((await GET(request())).status).toBe(503);
  send.mockResolvedValueOnce(Response.json(active)).mockResolvedValueOnce(new Response("<html>bad file</html>"));
  expect((await GET(request())).status).toBe(503);
});

it.each([404, 500])("handles storage failure %s without returning private diagnostics", async (status) => {
  send.mockResolvedValueOnce(Response.json(active))
    .mockResolvedValueOnce(new Response("private storage diagnostics", { status }));
  const result = await GET(request());
  expect(result.status).toBe(status === 404 ? 404 : 503);
  expect(await result.text()).not.toContain("private storage diagnostics");
});
