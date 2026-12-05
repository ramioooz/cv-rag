import { NextRequest } from "next/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createSession } from "../../lib/admin/session";
import { POST as chat } from "./chat/route";
import { POST as signIn } from "./admin/sign-in/route";
import { POST as testChat } from "./admin/test-chat/route";
import { POST as profile } from "./admin/profile/route";
import { POST as upload } from "./admin/resume/upload/route";
import { POST as ingest } from "./ingest/route";
import { POST as portraitUpload, GET as portraitPreview } from "./admin/profile/image/route";
import { POST as publish } from "./admin/resume/publish/route";
import { GET as portrait } from "./portfolio/image/route";
import { GET as download } from "./resume/download/route";
import { GET as consentRead, POST as consentUpdate } from "./admin/resume/download/route";
import { POST as maintenance } from "./maintenance/prune-rate-limits/route";

vi.mock("server-only", () => ({}));
vi.mock("../../lib/admin/provider-readiness", () => ({
  getProviderSetupReadiness: async () => ({ chat: true, embedding: true, ready: true }),
}));
vi.mock("../../lib/resume/prepared-pii-settings", () => ({
  getPreparedPiiRedactionEnabled: async () => false,
}));

const id = "11111111-1111-4111-8111-111111111111";
const secret = "test-session-secret-at-least-32-bytes";
const send = vi.fn();
const cases = [
  { name: "public chat", path: "/api/chat", handler: chat, max: 10, seconds: 60,
    body: JSON.stringify({ messages: [{ role: "user", content: "What did you build?" }] }) },
  { name: "sign-in", path: "/api/admin/sign-in", handler: signIn, max: 10, seconds: 300, body: "password=wrong" },
  { name: "test chat", path: "/api/admin/test-chat", handler: testChat, max: 10, seconds: 60, protected: true,
    body: JSON.stringify({ messages: [{ role: "user", content: "What did you build?" }] }) },
  { name: "profile draft", path: "/api/admin/profile", handler: profile, max: 10, seconds: 600, protected: true,
    body: JSON.stringify({ action: "draft", ingestionId: id }) },
  { name: "profile publication", path: "/api/admin/profile", handler: profile, max: 60, seconds: 60, protected: true,
    body: JSON.stringify({ action: "publish", ingestionId: id, publicPdfApproved: true,
      profile: { name: "Example Person", experience: [], projects: [], skills: [] } }) },
  { name: "PDF upload", path: "/api/admin/resume/upload?filename=resume.pdf", handler: upload, max: 20, seconds: 600, protected: true,
    body: "%PDF-1.4", type: "application/pdf" },
  { name: "PDF ingestion", path: "/api/ingest", handler: ingest, max: 20, seconds: 600, protected: true,
    body: JSON.stringify({ path: "resume.pdf" }) },
  { name: "portrait upload", path: `/api/admin/profile/image?ingestionId=${id}`, handler: portraitUpload, max: 30, seconds: 600, protected: true,
    body: "not processed", type: "image/png" },
  { name: "portrait preview", path: `/api/admin/profile/image?path=portraits/${id}/${id}.jpg`, handler: portraitPreview, max: 300, seconds: 60, protected: true },
  { name: "resume publication", path: "/api/admin/resume/publish", handler: publish, max: 3, seconds: 600, protected: true,
    body: JSON.stringify({ ingestionId: id, contents: ["Reviewed experience"] }), reads: ["read_reviewed_resume"] },
  { name: "public portrait", path: "/api/portfolio/image", handler: portrait, max: 300, seconds: 60 },
  { name: "public download", path: "/api/resume/download", handler: download, max: 60, seconds: 60 },
  { name: "consent read", path: "/api/admin/resume/download", handler: consentRead, max: 60, seconds: 60, protected: true },
  { name: "consent update", path: "/api/admin/resume/download", handler: consentUpdate, max: 60, seconds: 60, protected: true,
    body: JSON.stringify({ ingestionId: id, approved: true }) },
  { name: "maintenance", path: "/api/maintenance/prune-rate-limits", handler: maintenance, max: 10, seconds: 60, protected: true },
];

function request(spec: typeof cases[number], authorized = true) {
  return new NextRequest("https://portfolio.test" + spec.path, {
    method: spec.body === undefined && !spec.path.includes("maintenance") ? "GET" : "POST",
    headers: {
      origin: "https://portfolio.test", "x-portfolio-client-ip": "203.0.113.1",
      "content-type": spec.type ?? "application/json",
      ...(authorized && { cookie: `admin_session=${createSession(secret)}`,
        "x-admin-secret": "test-password", authorization: "Bearer test-maintenance-secret" }),
    },
    body: spec.body,
  });
}

beforeEach(() => {
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("PUBLIC_CHAT_ENABLED", "true");
  vi.stubEnv("VERCEL", undefined);
  vi.stubEnv("CHAT_TRUSTED_IP_HEADER", "x-portfolio-client-ip");
  vi.stubEnv("IP_HASH_SALT", "test-hashing-secret-at-least-32-bytes");
  vi.stubEnv("SUPABASE_URL", "https://database.example");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "sb_secret_test");
  vi.stubEnv("ADMIN_SECRET", "test-password");
  vi.stubEnv("ADMIN_SESSION_SECRET", secret);
  vi.stubEnv("KEEP_ALIVE_SECRET", "test-maintenance-secret");
  vi.stubEnv("RATE_LIMIT_RETENTION_DAYS", "7");
  vi.stubGlobal("fetch", send.mockReset().mockImplementation(async (url: URL) => {
    if (url.pathname.endsWith("check_rate_limit")) return Response.json(false);
    if (url.pathname.endsWith("portfolio_analytics_events")) return new Response(null, { status: 201 });
    if (url.pathname.endsWith("read_reviewed_resume")) return Response.json({ status: "prepared", contents: ["Reviewed experience"] });
    throw new Error("Work attempted before admission");
  }));
});

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

it.each(cases)("denies $name before costly work", async (spec) => {
  const response = await spec.handler(request(spec));
  if (spec.name === "sign-in") {
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe(
      "https://portfolio.test/admin/sign-in?next=%2Fadmin%2Fprovider-settings&error=rate-limited",
    );
  } else {
    expect(response.status).toBe(429);
  }
  expect(response.headers.get("retry-after")).toBe(String(spec.seconds));
  const admissions = send.mock.calls.filter(([url]) => url.pathname.endsWith("check_rate_limit"));
  expect(admissions).toHaveLength(1);
  expect(JSON.parse(admissions[0][1].body)).toMatchObject({ p_max: spec.max, p_window: `${spec.seconds} seconds` });
  expect(send.mock.calls.filter(([url]) => !url.pathname.endsWith("check_rate_limit")
    && !(spec.name === "public chat" && url.pathname.endsWith("portfolio_analytics_events")))
    .map(([url]) => url.pathname.split("/").at(-1))).toEqual(spec.reads ?? []);
});

it.each(cases.filter((spec) => spec.protected))("authenticates $name before consuming allowance", async (spec) => {
  expect((await spec.handler(request(spec, false))).status).toBe(401);
  expect(send).not.toHaveBeenCalled();
});

it("shares only the preparation counter across entry points", async () => {
  const keys = new Map<string, string>();
  for (const spec of cases) {
    send.mockClear();
    await spec.handler(request(spec));
    const call = send.mock.calls.find(([url]) => url.pathname.endsWith("check_rate_limit"));
    expect(call).toBeDefined();
    keys.set(spec.name, JSON.parse(call![1].body).p_ip_hash);
  }
  expect(keys.get("PDF upload")).toBe(keys.get("PDF ingestion"));
  expect(new Set(keys.values()).size).toBe(cases.length - 1);
});
