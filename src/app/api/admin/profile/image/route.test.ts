import { NextRequest } from "next/server";
import sharp from "sharp";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createSession } from "../../../../../lib/admin/session";
import { GET as preview, POST as upload } from "./route";
import { GET as publicImage } from "../../../portfolio/image/route";
import { POST as publish } from "../route";

vi.mock("server-only", () => ({}));

const replacement = vi.hoisted(() => ({ read: vi.fn() }));
vi.mock("../../../../../lib/resume/replacement", () => ({
  readResumeReplacement: replacement.read,
}));

const id = "11111111-1111-4111-8111-111111111111";
const secret = "test-session-secret-with-over-32-bytes";
const profile = { name: "Alex Example", experience: [], projects: [], skills: [] };
let active: { status: string; activeResumeId: string; profile: object | null };
let files: Map<string, Uint8Array>;

function request(path: string, body?: Uint8Array | string, authorized = true, type = "image/png") {
  return new NextRequest("https://portfolio.test" + path, {
    method: body === undefined ? "GET" : "POST",
    headers: {
      origin: "https://portfolio.test",
      "content-type": type,
      ...(authorized && { cookie: `admin_session=${createSession(secret)}` }),
    },
    body: body as BodyInit,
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
  active = { status: "published", activeResumeId: id, profile };
  files = new Map();
  replacement.read.mockReset().mockRejectedValue(new Error("Unavailable draft"));
  vi.stubGlobal("fetch", async (url: URL, options: RequestInit) => {
    if (url.pathname.endsWith("/check_rate_limit")) return Response.json(true);
    if (url.pathname.endsWith("/read_active_portfolio_profile")) return Response.json(active);
    if (url.pathname.endsWith("/publish_portfolio_profile")) {
      const input = JSON.parse(options.body as string);
      active = { ...active, profile: input.p_profile };
      return new Response(null, { status: 204 });
    }
    if (url.pathname.startsWith("/storage/v1/object/files/") && options.method === "POST") {
      files.set(url.pathname.replace("/storage/v1/object/files/", ""), options.body as Uint8Array);
      return Response.json({});
    }
    const path = url.pathname.replace("/storage/v1/object/authenticated/files/", "");
    const data = files.get(path);
    return data ? new Response(data as BodyInit) : new Response(null, { status: 404 });
  });
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it("requires authentication for uploads and draft previews", async () => {
  expect((await upload(request(`/api/admin/profile/image?ingestionId=${id}`, new Uint8Array([1]), false))).status).toBe(401);
  expect((await preview(request("/api/admin/profile/image?path=anything", undefined, false))).status).toBe(401);
});

it("rejects invalid, oversized, or unsupported images", async () => {
  const path = `/api/admin/profile/image?ingestionId=${id}`;
  expect((await upload(request(path, new TextEncoder().encode("not a picture")))).status).toBe(422);
  expect((await upload(request(path, new Uint8Array(4 * 1024 * 1024 + 1)))).status).toBe(413);
  expect((await upload(request(path, new TextEncoder().encode("<svg/>"), true, "image/svg+xml"))).status).toBe(415);
  const oversized = await sharp({ create: { width: 5000, height: 5000, channels: 3, background: "black" } }).png().toBuffer();
  expect((await upload(request(path, oversized))).status).toBe(422);
});

it("keeps uploads private until publication, then removes public access when unpublished", async () => {
  const bytes = await sharp({ create: { width: 24, height: 40, channels: 3, background: "red" } }).png().toBuffer();
  const result = await upload(request(`/api/admin/profile/image?ingestionId=${id}`, bytes));
  expect(result.status).toBe(201);
  const { portrait } = await result.json();
  expect(portrait).toMatch(new RegExp(`^portraits/${id}/[a-f0-9-]+\\.jpg$`));
  expect((await publicImage(request("/api/portfolio/image"))).status).toBe(404);
  const staged = await preview(request(`/api/admin/profile/image?path=${portrait}`));
  expect(staged.status).toBe(200);
  expect(staged.headers.get("content-type")).toBe("image/jpeg");
  const metadata = await sharp(Buffer.from(await staged.arrayBuffer())).metadata();
  expect(metadata.format).toBe("jpeg");
  expect(metadata.exif).toBeUndefined();
  const saved = await publish(request("/api/admin/profile", JSON.stringify({
    action: "publish", ingestionId: id, profile: { ...profile, portrait },
  }), true, "application/json"));
  expect(saved.status).toBe(200);
  const visible = await publicImage(request(`/api/portfolio/image?path=${portrait}`));
  expect(visible.status).toBe(200);
  expect(visible.headers.get("cache-control")).toContain("no-store");
  active.profile = profile;
  expect((await publicImage(request(`/api/portfolio/image?path=${portrait}`))).status).toBe(404);
});

it("rejects stale uploads and prevents arbitrary storage paths from being served", async () => {
  const other = "22222222-2222-4222-8222-222222222222";
  const result = await upload(request(`/api/admin/profile/image?ingestionId=${other}`, new Uint8Array([1])));
  expect(result.status).toBe(409);
  expect((await preview(request(`/api/admin/profile/image?path=portraits/${other}/${id}.jpg`))).status).toBe(404);
  active.profile = { ...profile, portrait: "../resumes/private.pdf" };
  expect((await publicImage(request("/api/portfolio/image"))).status).toBe(503);
});

it("accepts a fresh candidate portrait privately without changing the active profile", async () => {
  const candidate = "22222222-2222-4222-8222-222222222222";
  replacement.read.mockResolvedValue({ ingestionId: candidate, status: "draft" });
  const bytes = await sharp({ create: { width: 20, height: 20, channels: 3, background: "blue" } }).png().toBuffer();
  const result = await upload(request(`/api/admin/profile/image?ingestionId=${candidate}`, bytes));
  expect(result.status).toBe(201);
  const { portrait } = await result.json();
  expect((await preview(request(`/api/admin/profile/image?path=${portrait}`))).status).toBe(200);
  expect((await publicImage(request(`/api/portfolio/image?path=${portrait}`))).status).toBe(404);
  expect(active.profile).toEqual(profile);
  replacement.read.mockResolvedValue({ ingestionId: candidate, status: "stale" });
  expect((await upload(request(`/api/admin/profile/image?ingestionId=${candidate}`, bytes))).status).toBe(409);
  expect((await preview(request(`/api/admin/profile/image?path=${portrait}`))).status).toBe(404);
});
