import { NextRequest } from "next/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createSession } from "../../../../lib/admin/session";
import { maxDuration, POST } from "./route";

const { preparedDraft, activeDraft, readActive, publish, publishPrepared, readiness } = vi.hoisted(() => ({
  preparedDraft: vi.fn(), activeDraft: vi.fn(), readActive: vi.fn(), publish: vi.fn(), publishPrepared: vi.fn(), readiness: vi.fn(),
}));
vi.mock("../../../../lib/portfolio/draft", () => ({
  generatePreparedPortfolioDraft: preparedDraft, generatePortfolioDraft: activeDraft,
  PortfolioDraftGenerationError: class PortfolioDraftGenerationError extends Error {},
}));
vi.mock("../../../../lib/portfolio/profile", () => ({
  isPortfolioProfile: () => true, publishPortfolioProfile: publish,
  publishPreparedResumeWithProfile: publishPrepared, readActivePortfolioProfile: readActive,
}));
vi.mock("../../../../lib/security/rate-limit", () => ({ enforceRateLimit: vi.fn(async () => undefined) }));
vi.mock("../../../../lib/admin/provider-readiness", () => ({ getProviderSetupReadiness: readiness }));

function request(body: unknown) {
  const secret = "test-session-secret-with-over-32-bytes";
  vi.stubEnv("ADMIN_SESSION_SECRET", secret);
  return new NextRequest("https://portfolio.test/api/admin/profile", {
    method: "POST", headers: { origin: "https://portfolio.test", "content-type": "application/json",
      cookie: `admin_session=${createSession(secret)}` }, body: JSON.stringify(body),
  });
}
beforeEach(() => {
  vi.stubEnv("NODE_ENV", "development"); vi.stubEnv("VERCEL", undefined); vi.stubEnv("CHAT_TRUSTED_IP_HEADER", undefined);
  preparedDraft.mockReset().mockResolvedValue({ name: "Example", experience: [], projects: [], skills: [] });
  activeDraft.mockReset(); readActive.mockReset(); publish.mockReset();
  publishPrepared.mockReset(); readiness.mockReset().mockResolvedValue({ chat: true, embedding: true, ready: true });
});
afterEach(() => { vi.unstubAllEnvs(); vi.resetAllMocks(); });

it("allows enough route time for one profile draft request", () => {
  expect(maxDuration).toBe(60);
});

it("creates the first profile draft only from prepared chunks in profile review", async () => {
  const response = await POST(request({ action: "draft_prepared", ingestionId: "10000000-0000-4000-8000-000000000003" }));
  expect(response.status).toBe(200);
  expect(preparedDraft).toHaveBeenCalledWith("10000000-0000-4000-8000-000000000003", expect.any(AbortSignal), expect.any(String));
  expect(readActive).not.toHaveBeenCalled();
  expect(publish).not.toHaveBeenCalled();
});

it("returns a specific, credential-safe draft generation error to administrators", async () => {
  preparedDraft.mockRejectedValue(new Error("Google provider returned 429 RESOURCE_EXHAUSTED; key=AIzaSyDUMMYSECRETKEY012345678901234567890"));
  const response = await POST(request({ action: "draft_prepared", ingestionId: "10000000-0000-4000-8000-000000000003" }));
  const body = await response.json();

  expect(response.status).toBe(503);
  expect(body.error).toContain("429 RESOURCE_EXHAUSTED");
  expect(body.error).not.toContain("DUMMYSECRETKEY");
  expect(body.error).toContain("[redacted]");
  expect(body.error).toContain("No profile changes were made");
  expect(body.error).toContain("Generate the draft again to retry");
});

it("returns a clear manual-retry message when draft generation times out", async () => {
  preparedDraft.mockRejectedValue(new DOMException("The operation was aborted due to timeout", "TimeoutError"));
  const response = await POST(request({ action: "draft_prepared", ingestionId: "10000000-0000-4000-8000-000000000003" }));
  const body = await response.json();

  expect(response.status).toBe(503);
  expect(body.error).toContain("Draft generation timed out");
  expect(body.error).toContain("No profile changes were made");
  expect(body.error).toContain("Generate the draft again to retry");
});

it.each(["draft_prepared", "publish_prepared"] as const)("blocks %s until provider setup is ready", async (action) => {
  readiness.mockResolvedValue({ chat: true, embedding: false, ready: false });
  const response = await POST(request({
    action, ingestionId: "10000000-0000-4000-8000-000000000003",
    profile: {}, publicPdfApproved: false,
  }));

  expect(response.status).toBe(409);
  expect(preparedDraft).not.toHaveBeenCalled();
  expect(publishPrepared).not.toHaveBeenCalled();
});

it("keeps ordinary public-profile publication available when provider setup is incomplete", async () => {
  readiness.mockResolvedValue({ chat: false, embedding: false, ready: false });
  publish.mockResolvedValue("published");
  const response = await POST(request({
    action: "publish", ingestionId: "10000000-0000-4000-8000-000000000003",
    profile: {}, publicPdfApproved: false,
  }));

  expect(response.status).toBe(200);
  expect(readiness).not.toHaveBeenCalled();
});
