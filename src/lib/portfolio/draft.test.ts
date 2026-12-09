import { afterEach, expect, it, vi } from "vitest";
import { generatePreparedPortfolioDraft } from "./draft";

function expectStrictObjectSchemas(value: unknown): void {
  if (Array.isArray(value)) {
    value.forEach(expectStrictObjectSchemas);
    return;
  }
  if (!value || typeof value !== "object") return;

  const schema = value as Record<string, unknown>;
  if (schema.type === "object") {
    const properties = schema.properties as Record<string, unknown>;
    expect(schema.additionalProperties).toBe(false);
    expect(schema.required).toEqual(Object.keys(properties));
  }
  Object.values(schema).forEach(expectStrictObjectSchemas);
}

const { generate } = vi.hoisted(() => ({ generate: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("../ai/provider-settings", () => ({
  resolveActiveChatModel: async () => ({ provider: "google", model: "test-model", apiKey: "test-key" }),
}));
vi.mock("../ai/provider-registry", () => ({ getChatModel: () => "test-model" }));
vi.mock("../ai/usage-limits", () => ({ recordProviderUsage: vi.fn() }));
vi.mock("ai", () => ({ generateText: generate, jsonSchema: (schema: unknown) => schema, Output: { object: (value: unknown) => value } }));

afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.resetAllMocks(); });

it("generates a profile draft from approved prepared chunks", async () => {
  vi.stubEnv("SUPABASE_URL", "https://example.supabase.co");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "sb_secret_fake");
  vi.stubGlobal("fetch", async () => Response.json({ contents: ["Software engineer at Example"], piiRedactionEnabled: false }));
  const output = {
    name: null, title: null, summary: null,
    experience: [{ role: "Software Engineer", organization: null, period: null, details: null }],
    education: [], projects: [], skills: ["TypeScript"],
  };
  generate.mockResolvedValue({ output, usage: { inputTokens: 10, outputTokens: 5 } });
  await expect(generatePreparedPortfolioDraft("10000000-0000-4000-8000-000000000003", AbortSignal.timeout(1000))).resolves.toEqual({
    experience: [{ role: "Software Engineer" }], education: [], projects: [], skills: ["TypeScript"],
  });
  expect(generate).toHaveBeenCalledWith(expect.objectContaining({ prompt: JSON.stringify(["Software engineer at Example"]) }));
  const schema = generate.mock.calls[0][0].output.schema;
  expect(schema.properties.education).toMatchObject({ type: "array" });
  expectStrictObjectSchemas(schema);
});

it("extracts header contact details after draft generation when redaction is disabled", async () => {
  vi.stubEnv("SUPABASE_URL", "https://example.supabase.co");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "sb_secret_fake");
  vi.stubGlobal("fetch", async () => Response.json({
    contents: ["Maya Reed\nBristol | maya.reed@example.com | portfolio.example.com/maya\nEDUCATION\nBA Media Production"],
    piiRedactionEnabled: false,
  }));
  const output = { name: "Maya Reed", experience: [], education: [{ qualification: "BA Media Production" }], projects: [], skills: [] };
  generate.mockResolvedValue({ output, usage: { inputTokens: 10, outputTokens: 5 } });
  await expect(generatePreparedPortfolioDraft("10000000-0000-4000-8000-000000000003", AbortSignal.timeout(1000)))
    .resolves.toEqual({ ...output, contact: {
      email: "maya.reed@example.com", url: "https://portfolio.example.com/maya", location: "Bristol",
    } });
});

it("does not restore résumé contact details when PII redaction is enabled", async () => {
  vi.stubEnv("SUPABASE_URL", "https://example.supabase.co");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "sb_secret_fake");
  vi.stubGlobal("fetch", async () => Response.json({
    contents: ["Maya Reed\nBristol | maya.reed@example.com | portfolio.example.com/maya"],
    piiRedactionEnabled: true,
  }));
  const output = { name: "Maya Reed", experience: [], education: [], projects: [], skills: [] };
  generate.mockResolvedValue({ output, usage: { inputTokens: 10, outputTokens: 5 } });
  await expect(generatePreparedPortfolioDraft("10000000-0000-4000-8000-000000000003", AbortSignal.timeout(1000)))
    .resolves.toEqual(output);
});

it("does not generate a draft when the candidate is not in profile review", async () => {
  vi.stubEnv("SUPABASE_URL", "https://example.supabase.co");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "sb_secret_fake");
  vi.stubGlobal("fetch", async () => new Response(null, { status: 409 }));
  await expect(generatePreparedPortfolioDraft("10000000-0000-4000-8000-000000000003", AbortSignal.timeout(1000)))
    .rejects.toThrow("approved prepared resume text");
  expect(generate).not.toHaveBeenCalled();
});
