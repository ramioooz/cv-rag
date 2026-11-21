import { NextRequest } from "next/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createSession } from "../../../../lib/admin/session";
import { POST } from "./route";
vi.mock("server-only", () => ({}));
const mocks = vi.hoisted(() => ({ read: vi.fn(), generate: vi.fn(), active: vi.fn(), publish: vi.fn() }));
vi.mock("../../../../lib/resume/replacement", () => ({ readResumeReplacement: mocks.read }));
vi.mock("../../../../lib/portfolio/draft", () => ({ generatePortfolioDraft: mocks.generate }));
vi.mock("../../../../lib/portfolio/profile", async importOriginal => ({ ...await importOriginal<object>(), readActivePortfolioProfile: mocks.active, publishPortfolioProfile: mocks.publish }));
vi.mock("../../../../lib/security/rate-limit", () => ({ enforceRateLimit: async () => null }));
const id = "11111111-1111-4111-8111-111111111111";
const secret = "test-session-secret-with-over-32-bytes";
const draft = { name: "Example", experience: [], projects: [], skills: [] };
function request(body: object, authorized = true) {
  return new NextRequest("https://portfolio.test/api/admin/profile", { method: "POST", headers: { origin: "https://portfolio.test", "content-type": "application/json", ...(authorized && {cookie: `admin_session=${createSession(secret)}`}) }, body: JSON.stringify(body) });
}
beforeEach(() => {
  vi.stubEnv("ADMIN_SESSION_SECRET", secret);
  vi.clearAllMocks();
  mocks.read.mockResolvedValue({ ingestionId: id, revision: 1, reviewHash: "a".repeat(64), status: "draft", workflowStage: "chunks_approved" });
  mocks.generate.mockResolvedValue(draft);
  mocks.active.mockResolvedValue({ activeResumeId: id });
  mocks.publish.mockResolvedValue("published");
});
afterEach(() => vi.unstubAllEnvs());
it("requires authentication before candidate access", async () => {
  expect((await POST(request({action: "draft", ingestionId: id, revision: 1}, false))).status).toBe(401);
  expect(mocks.read).not.toHaveBeenCalled();
});
it("generates from the selected saved candidate only", async () => {
  const result = await POST(request({ action: "draft", ingestionId: id, revision: 1 }));
  expect(result.status).toBe(200);
  expect(await result.json()).toEqual({ draft });
  expect(mocks.generate).toHaveBeenCalledWith(id, expect.any(AbortSignal), "prepared");
  expect(mocks.publish).not.toHaveBeenCalled();
});
it("rejects stale candidate revisions before generation and changed revisions after it", async () => {
  expect((await POST(request({action: "draft", ingestionId: id, revision: 0}))).status).toBe(409);
  expect(mocks.generate).not.toHaveBeenCalled();
  mocks.read.mockResolvedValueOnce({ revision: 1, reviewHash: "a", status: "draft", workflowStage: "chunks_approved" })
    .mockResolvedValueOnce({ revision: 2, reviewHash: "b", status: "draft", workflowStage: "chunks_approved" });
  expect((await POST(request({action: "draft", ingestionId: id, revision: 1}))).status).toBe(409);
});
it("retains independent live profile publication and generation", async () => {
  expect((await POST(request({action: "publish", ingestionId: id, profile: draft}))).status).toBe(200);
  expect((await POST(request({action: "draft", ingestionId: id}))).status).toBe(200);
  expect(mocks.generate).toHaveBeenCalledWith(id, expect.any(AbortSignal));
});
