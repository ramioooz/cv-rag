import { NextRequest } from "next/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createSession } from "../../../../../lib/admin/session";
import { POST } from "./route";

const { read, generate } = vi.hoisted(() => ({ read: vi.fn(), generate: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("../../../../../lib/resume/replacement", () => ({ readResumeReplacement: read, ReplacementError: class extends Error { constructor(readonly status: number, message: string) { super(message); } } }));
vi.mock("../../../../../lib/chat/answer", () => ({ generateResumeAnswer: generate }));

const id = "11111111-1111-4111-8111-111111111111";
function request(authorized = true, message = "Where did Rami work?") {
  const secret = "test-session-secret-with-over-32-bytes";
  vi.stubEnv("ADMIN_SESSION_SECRET", secret);
  return new NextRequest(`https://portfolio.test/api/admin/resume/candidate-chat?ingestionId=${id}`, {
    method: "POST", headers: { origin: "https://portfolio.test", ...(authorized && { cookie: `admin_session=${createSession(secret)}` }) },
    body: JSON.stringify({ messages: [{ role: "user", content: message }] }),
  });
}
beforeEach(() => {
  vi.stubEnv("NODE_ENV", "development"); vi.stubEnv("VERCEL", undefined); vi.stubEnv("CHAT_TRUSTED_IP_HEADER", undefined);
  vi.stubEnv("IP_HASH_SALT", "test-hashing-secret-at-least-32-bytes"); vi.stubEnv("SUPABASE_URL", "https://database.test");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "sb_secret_test"); vi.stubGlobal("fetch", async () => Response.json(true));
  read.mockReset().mockResolvedValue({ ingestionId: id, status: "draft", workflowStage: "prepared", chunks: [
    { content: "Engineer at Northwind Labs.", metadata: { section: "Experience" } },
    { content: "Volunteer at City Library.", metadata: { section: "Other" } },
  ] });
  generate.mockReset().mockResolvedValue("Rami worked at Northwind Labs.");
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

it("requires an admin session before loading a private candidate", async () => {
  expect((await POST(request(false))).status).toBe(401);
  expect(read).not.toHaveBeenCalled(); expect(generate).not.toHaveBeenCalled();
});
it("answers using only the best matching prepared candidate chunks", async () => {
  const response = await POST(request());
  expect(response.status).toBe(200);
  const body = await response.json();
  expect(body).toMatchObject({ ingestionId: id, answer: "Rami worked at Northwind Labs." });
  expect(body.chunks.map((chunk: { content: string }) => chunk.content)).toEqual(["Engineer at Northwind Labs.", "Volunteer at City Library."]);
  expect(generate).toHaveBeenCalledWith("Where did Rami work?", [], [expect.objectContaining({ content: "Engineer at Northwind Labs." }), expect.objectContaining({ content: "Volunteer at City Library." })], expect.any(AbortSignal));
});
it("does not test a published or unavailable candidate", async () => {
  read.mockResolvedValueOnce({ ingestionId: id, status: "published", workflowStage: "published", chunks: [] });
  expect((await POST(request())).status).toBe(409); expect(generate).not.toHaveBeenCalled();
});
