import { NextRequest } from "next/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createSession } from "../../../../../lib/admin/session";
import { POST } from "./route";

const { embed, embeddingConfiguration, piiRedactionEnabled } = vi.hoisted(() => ({
  embed: vi.fn(), piiRedactionEnabled: vi.fn(),
  embeddingConfiguration: { provider: "google", model: "gemini-embedding-001", dimensions: 768 } as const,
}));
vi.mock("../../../../../lib/ai/embeddings", () => ({ embedResumeChunks: embed }));
vi.mock("../../../../../lib/ai/provider-settings", () => ({
  getPreparedEmbeddingConfiguration: async () => embeddingConfiguration,
}));
vi.mock("../../../../../lib/resume/prepared-pii-settings", () => ({
  getPreparedPiiRedactionEnabled: piiRedactionEnabled,
}));
vi.mock("../../../../../lib/admin/provider-readiness", () => ({
  getProviderSetupReadiness: async () => ({ chat: true, embedding: true, ready: true }),
}));

function request(body: unknown, authorized = true) {
  const secret = "test-session-secret-with-over-32-bytes";
  vi.stubEnv("ADMIN_SESSION_SECRET", secret);
  return new NextRequest("https://portfolio.test/api/admin/resume/review", {
    method: "POST", headers: { origin: "https://portfolio.test", "content-type": "application/json",
      ...(authorized && { cookie: `admin_session=${createSession(secret)}` }) }, body: JSON.stringify(body),
  });
}

beforeEach(() => {
  vi.stubEnv("NODE_ENV", "development"); vi.stubEnv("VERCEL", undefined); vi.stubEnv("CHAT_TRUSTED_IP_HEADER", undefined);
  vi.stubEnv("IP_HASH_SALT", "test-hashing-secret-at-least-32-bytes"); vi.stubEnv("SUPABASE_URL", "https://database.example");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "sb_secret_test");
  embed.mockResolvedValue([[1, ...Array<number>(767).fill(0)]]);
  piiRedactionEnabled.mockResolvedValue(false);
  vi.stubGlobal("fetch", async (input: string | URL | Request) => {
    const url = String(input);
    return url.includes("check_rate_limit") ? Response.json(true) : Response.json({ reviewStage: "testing" });
  });
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.resetAllMocks(); });

it("requires an admin session before approving a staged revision", async () => {
  expect((await POST(request({ action: "approve_chunks" }, false))).status).toBe(401);
  expect(embed).not.toHaveBeenCalled();
});

it("stores approved chunk embeddings and enters the testing stage", async () => {
  const response = await POST(request({ action: "approve_chunks", ingestionId: "10000000-0000-4000-8000-000000000003", contents: ["Built sensors"] }));
  expect(response.status).toBe(200);
  expect(embed).toHaveBeenCalledWith(["Built sensors"], expect.any(AbortSignal), embeddingConfiguration);
});

it("reuses embeddings when reviewed text is unchanged after returning to editing", async () => {
  vi.stubGlobal("fetch", async (input: string | URL | Request) => {
    return String(input).includes("check_rate_limit") ? Response.json(true)
      : String(input).includes("prepared_resume_embeddings_match") ? Response.json(true)
        : Response.json({ reviewStage: "testing", reusedEmbeddings: true });
  });
  const response = await POST(request({ action: "approve_chunks", ingestionId: "10000000-0000-4000-8000-000000000003", contents: ["Built sensors"] }));
  expect(response.status).toBe(200);
  expect(embed).not.toHaveBeenCalled();
});

it.each(["return_to_editing", "approve_test"])("supports the %s stage transition", async (action) => {
  const response = await POST(request({ action, ingestionId: "10000000-0000-4000-8000-000000000003" }));
  expect(response.status).toBe(200);
  expect(embed).not.toHaveBeenCalled();
});

it("rejects empty or malformed reviewed chunks", async () => {
  expect((await POST(request({ action: "approve_chunks", ingestionId: "10000000-0000-4000-8000-000000000003", contents: [""] }))).status).toBe(400);
  expect(embed).not.toHaveBeenCalled();
});

it("rejects malformed candidate identifiers and private reviewed text before embedding", async () => {
  expect((await POST(request({ action: "approve_chunks", contents: ["Public text"] }))).status).toBe(400);
  expect((await POST(request({ action: "approve_chunks", ingestionId: "not-an-id", contents: ["Public text"] }))).status).toBe(400);
  piiRedactionEnabled.mockResolvedValue(true);
  expect((await POST(request({ action: "approve_chunks", ingestionId: "10000000-0000-4000-8000-000000000003", contents: ["person@example.test"] }))).status).toBe(400);
  expect(embed).not.toHaveBeenCalled();
});

it("allows contact details when the prepared résumé has PII redaction disabled", async () => {
  const response = await POST(request({ action: "approve_chunks", ingestionId: "10000000-0000-4000-8000-000000000003", contents: ["person@example.test"] }));
  expect(response.status).toBe(200);
  expect(piiRedactionEnabled).toHaveBeenCalledWith("10000000-0000-4000-8000-000000000003", expect.any(AbortSignal));
});

it("rejects approval when the server-side rate limit is reached", async () => {
  vi.stubGlobal("fetch", async (input: string | URL | Request) => String(input).includes("check_rate_limit")
    ? Response.json(false) : Response.json({ reviewStage: "testing" }));
  expect((await POST(request({ action: "approve_chunks", ingestionId: "10000000-0000-4000-8000-000000000003", contents: ["Built sensors"] }))).status).toBe(429);
  expect(embed).not.toHaveBeenCalled();
});
