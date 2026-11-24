import { NextRequest } from "next/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { GET } from "./route";

vi.mock("server-only", () => ({}));

const id = "11111111-1111-4111-8111-111111111111";
const other = "22222222-2222-4222-8222-222222222222";
const pdf = "%PDF-1.4\nOriginal contact: public@example.com\n%%EOF";
const send = vi.fn();
const active = { activeResumeId: id, filename: "original.pdf", storagePath: "private/original.pdf", approved: true };
const profile = { name: "Alex Example", title: "Senior Software Engineer", experience: [], projects: [], skills: [] };
const request = (query = "") => new NextRequest("https://portfolio.test/api/resume/download" + query);

beforeEach(() => {
  vi.stubEnv("NODE_ENV", "development");
  vi.stubEnv("VERCEL", undefined);
  vi.stubEnv("CHAT_TRUSTED_IP_HEADER", undefined);
  vi.stubEnv("IP_HASH_SALT", "test-hashing-secret-at-least-32-bytes");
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
    .mockResolvedValueOnce(Response.json({ status: "published", activeResumeId: id, portraitVisible: false, profile }))
    .mockResolvedValueOnce(Response.json(active));
  const result = await GET(request());
  expect(result.status).toBe(200);
  expect(await result.text()).toBe(pdf);
  expect(result.headers.get("content-type")).toBe("application/pdf");
  expect(result.headers.get("content-disposition")).toBe('attachment; filename="Alex Example - Senior Software Engineer.pdf"; filename*=UTF-8\'\'Alex%20Example%20-%20Senior%20Software%20Engineer.pdf');
  expect(result.headers.get("cache-control")).toContain("no-store");
  expect(result.headers.get("x-content-type-options")).toBe("nosniff");
  expect(send.mock.calls[1][0].pathname).toBe("/storage/v1/object/authenticated/resumes/private/original.pdf");
  expect(send.mock.calls[1][1].headers.get("apikey")).toBe("sb_secret_fake");
});

it("serves the approved PDF inline when explicitly requested for viewing", async () => {
  send.mockResolvedValueOnce(Response.json(active))
    .mockResolvedValueOnce(new Response(pdf))
    .mockResolvedValueOnce(Response.json({ status: "published", activeResumeId: id, portraitVisible: false, profile }))
    .mockResolvedValueOnce(Response.json(active));
  const result = await GET(request(`?ingestionId=${id}&disposition=inline`));

  expect(result.status).toBe(200);
  expect(result.headers.get("content-type")).toBe("application/pdf");
  expect(result.headers.get("content-disposition")).toBe('inline; filename="Alex Example - Senior Software Engineer.pdf"; filename*=UTF-8\'\'Alex%20Example%20-%20Senior%20Software%20Engineer.pdf');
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
    .mockResolvedValueOnce(Response.json({ status: "published", activeResumeId: id, portraitVisible: false, profile }))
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

it.each([
  { saved: { ...profile, title: undefined }, expected: "Alex Example.pdf" },
  { saved: { ...profile, name: 'Alex "Example" / Dev', title: "Senior\\Software: Engineer\r\nLead" }, expected: "Alex Example Dev - Senior Software Engineer Lead.pdf" },
  { saved: { ...profile, name: "أليكس مثال", title: "مهندس برمجيات" }, expected: "أليكس مثال - مهندس برمجيات.pdf" },
  { saved: { ...profile, name: "Alex O'Example", title: "Engineer (R&D)" }, expected: "Alex O'Example - Engineer (R&D).pdf" },
  { saved: { ...profile, name: "CON", title: undefined }, expected: "resume - CON.pdf" },
])("uses a safe descriptive filename: $expected", async ({ saved, expected }) => {
  send.mockResolvedValueOnce(Response.json(active))
    .mockResolvedValueOnce(new Response(pdf))
    .mockResolvedValueOnce(Response.json({ status: "published", activeResumeId: id, portraitVisible: false, profile: saved }))
    .mockResolvedValueOnce(Response.json(active));
  const result = await GET(request());
  expect(result.status).toBe(200);
  const disposition = result.headers.get("content-disposition")!;
  expect(decodeURIComponent(disposition.split("filename*=UTF-8''")[1])).toBe(expected);
  expect(disposition).not.toMatch(/[\r\n]/);
  expect(disposition).toMatch(/^attachment; filename="[^"\\/]+\.pdf"; filename\*=UTF-8''/);
});

it("bounds multibyte filenames without breaking their encoding or PDF extension", async () => {
  send.mockResolvedValueOnce(Response.json(active))
    .mockResolvedValueOnce(new Response(pdf))
    .mockResolvedValueOnce(Response.json({ status: "published", activeResumeId: id,
      portraitVisible: false, profile: { ...profile, name: "é".repeat(120), title: "界".repeat(160) } }))
    .mockResolvedValueOnce(Response.json(active));
  const result = await GET(request());
  expect(result.status).toBe(200);
  const filename = decodeURIComponent(result.headers.get("content-disposition")!.split("filename*=UTF-8''")[1]);
  expect(Buffer.byteLength(filename, "utf8")).toBeLessThan(255);
  expect(filename).toMatch(/\.pdf$/);
});

it.each([
    { status: "profile_pending", activeResumeId: id, profile: null, portraitVisible: false },
  { status: "published", activeResumeId: other, profile, portraitVisible: false },
])("uses a generic filename without a matching published profile", async (state) => {
  send.mockResolvedValueOnce(Response.json(active))
    .mockResolvedValueOnce(new Response(pdf))
    .mockResolvedValueOnce(Response.json(state))
    .mockResolvedValueOnce(Response.json(active));
  const result = await GET(request());
  expect(result.status).toBe(200);
  expect(result.headers.get("content-disposition")).toBe('attachment; filename="resume.pdf"; filename*=UTF-8\'\'resume.pdf');
});

it("keeps approved downloads available when profile lookup fails", async () => {
  send.mockResolvedValueOnce(Response.json(active))
    .mockResolvedValueOnce(new Response(pdf))
    .mockRejectedValueOnce(new Error("Profile lookup unavailable"))
    .mockResolvedValueOnce(Response.json(active));
  const result = await GET(request());
  expect(result.status).toBe(200);
  expect(result.headers.get("content-disposition")).toContain('filename="resume.pdf"');
});
