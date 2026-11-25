import { afterEach, expect, it, vi } from "vitest";
import { generatePreparedPortfolioDraft } from "./draft";

const { generate } = vi.hoisted(() => ({ generate: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("../ai/provider-settings", () => ({
  resolveActiveChatModel: async () => ({ provider: "google", model: "test-model", apiKey: "test-key" }),
}));
vi.mock("../ai/provider-registry", () => ({ getChatModel: () => "test-model" }));
vi.mock("../ai/usage-limits", () => ({ recordProviderUsage: vi.fn() }));
vi.mock("ai", () => ({ generateText: generate, jsonSchema: (schema: unknown) => schema, Output: { object: () => ({}) } }));

afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.resetAllMocks(); });

it("generates a profile draft from approved prepared chunks", async () => {
  vi.stubEnv("SUPABASE_URL", "https://example.supabase.co");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "sb_secret_fake");
  vi.stubGlobal("fetch", async () => Response.json({ contents: ["Software engineer at Example"] }));
  const output = { name: "Example Person", experience: [], projects: [], skills: ["TypeScript"] };
  generate.mockResolvedValue({ output, usage: { inputTokens: 10, outputTokens: 5 } });
  await expect(generatePreparedPortfolioDraft("10000000-0000-4000-8000-000000000003", AbortSignal.timeout(1000))).resolves.toEqual(output);
  expect(generate).toHaveBeenCalledWith(expect.objectContaining({ prompt: JSON.stringify(["Software engineer at Example"]) }));
});

it("does not generate a draft when the candidate is not in profile review", async () => {
  vi.stubEnv("SUPABASE_URL", "https://example.supabase.co");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "sb_secret_fake");
  vi.stubGlobal("fetch", async () => new Response(null, { status: 409 }));
  await expect(generatePreparedPortfolioDraft("10000000-0000-4000-8000-000000000003", AbortSignal.timeout(1000)))
    .rejects.toThrow("approved prepared resume text");
  expect(generate).not.toHaveBeenCalled();
});
