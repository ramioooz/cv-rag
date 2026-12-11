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
vi.mock("ai", () => ({
  generateText: generate,
  jsonSchema: (schema: unknown) => schema,
  Output: { object: (value: unknown) => value },
  NoObjectGeneratedError: {
    isInstance: (error: unknown) => error instanceof Error && error.name === "AI_NoObjectGeneratedError",
  },
}));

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
  expect(schema.properties.summary).toMatchObject({ type: ["string", "null"], maxLength: 2000 });
  expect(schema.properties.experience).toMatchObject({ type: "array", maxItems: 30 });
  expect(schema.properties.education).toMatchObject({ type: "array", maxItems: 30 });
  expect(schema.properties.projects).toMatchObject({ type: "array", maxItems: 30 });
  expect(schema.properties.skills).toMatchObject({ type: "array", maxItems: 80 });
  const experience = schema.properties.experience as { items: { properties: Record<string, unknown> } };
  const experienceProperties = experience.items.properties;
  expect(experienceProperties.role).toMatchObject({ type: "string", maxLength: 160 });
  expect(experienceProperties.details).toMatchObject({ type: ["array", "null"], maxItems: 24 });
  const details = experienceProperties.details as { items: { properties: Record<string, unknown> } };
  expect(details.items.properties.text).toMatchObject({ type: "string", maxLength: 2000 });
  expectStrictObjectSchemas(schema);
});

it("builds a detailed introduction from profile evidence split across chunks", async () => {
  vi.stubEnv("SUPABASE_URL", "https://example.supabase.co");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "sb_secret_fake");
  const contents = [
    "PROFILE\nExperienced product designer with a decade building accessible digital products.",
    "PROFILE\nSpecializes in design systems, user research, and financial services applications.",
  ];
  vi.stubGlobal("fetch", async () => Response.json({ contents, piiRedactionEnabled: true }));
  const summary = "Experienced product designer with a decade building accessible digital products. Specializes in design systems, user research, and financial services applications.";
  generate.mockResolvedValue({
    output: { name: null, title: "Product Designer", summary, experience: [], education: [], projects: [], skills: [] },
    usage: { inputTokens: 10, outputTokens: 30 },
  });

  await expect(generatePreparedPortfolioDraft("10000000-0000-4000-8000-000000000003", AbortSignal.timeout(1000)))
    .resolves.toMatchObject({ summary });
  const request = generate.mock.calls[0][0];
  expect(request.prompt).toBe(JSON.stringify(contents));
  expect(request.system).toContain("all relevant resume passages");
  expect(request.system).toContain("Do not omit key supported details just to make it shorter");
});

it("retries an incomplete structured response with a larger output allowance", async () => {
  vi.stubEnv("SUPABASE_URL", "https://example.supabase.co");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "sb_secret_fake");
  vi.stubGlobal("fetch", async () => Response.json({ contents: ["PROFILE\nA complete source profile."], piiRedactionEnabled: true }));
  const incomplete = Object.assign(new Error("No object generated: private generated response"), {
    name: "AI_NoObjectGeneratedError",
    text: "private generated response",
    usage: { inputTokens: 10, outputTokens: 4096 },
    finishReason: "length",
  });
  const output = { name: "Maya Reed", experience: [], education: [], projects: [], skills: [] };
  generate.mockRejectedValueOnce(incomplete).mockResolvedValueOnce({ output, usage: { inputTokens: 10, outputTokens: 20 } });

  await expect(generatePreparedPortfolioDraft("10000000-0000-4000-8000-000000000003", AbortSignal.timeout(1000)))
    .resolves.toMatchObject(output);
  expect(generate).toHaveBeenCalledTimes(2);
  expect(generate.mock.calls[0][0].maxOutputTokens).toBe(4096);
  expect(generate.mock.calls[1][0].maxOutputTokens).toBe(8192);
});

it("hides generated model text when structured output fails twice", async () => {
  vi.stubEnv("SUPABASE_URL", "https://example.supabase.co");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "sb_secret_fake");
  vi.stubGlobal("fetch", async () => Response.json({ contents: ["PROFILE\nA complete source profile."], piiRedactionEnabled: true }));
  const invalid = Object.assign(new Error("No object generated: private generated response"), {
    name: "AI_NoObjectGeneratedError",
    text: "private generated response",
    usage: { inputTokens: 10, outputTokens: 100 },
    finishReason: "stop",
  });
  generate.mockRejectedValueOnce(invalid).mockRejectedValueOnce(invalid);

  let caught: unknown;
  try {
    await generatePreparedPortfolioDraft("10000000-0000-4000-8000-000000000003", AbortSignal.timeout(1000));
  } catch (error) {
    caught = error;
  }
  expect(caught).toBeInstanceOf(Error);
  expect((caught as Error).message).toContain("could not be read as a profile after a retry");
  expect((caught as Error).message).not.toContain("private generated response");
  expect(generate).toHaveBeenCalledTimes(2);
});

it("retries a parsed draft that exceeds the profile field limits", async () => {
  vi.stubEnv("SUPABASE_URL", "https://example.supabase.co");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "sb_secret_fake");
  vi.stubGlobal("fetch", async () => Response.json({ contents: ["PROFILE\nA complete source profile."], piiRedactionEnabled: true }));
  const invalidOutput = {
    name: "Maya Reed", summary: "x".repeat(2001), experience: [], education: [], projects: [], skills: [],
  };
  const validOutput = {
    name: "Maya Reed", summary: "Experienced designer.", experience: [], education: [], projects: [], skills: [],
  };
  generate.mockResolvedValueOnce({ output: invalidOutput, usage: { inputTokens: 10, outputTokens: 30 } })
    .mockResolvedValueOnce({ output: validOutput, usage: { inputTokens: 10, outputTokens: 20 } });

  await expect(generatePreparedPortfolioDraft("10000000-0000-4000-8000-000000000003", AbortSignal.timeout(1000)))
    .resolves.toMatchObject(validOutput);
  expect(generate).toHaveBeenCalledTimes(2);
  expect(generate.mock.calls[1][0].system).toContain("previous response did not satisfy profile validation");
});

it("returns a safe actionable error when the draft still violates profile limits after retry", async () => {
  vi.stubEnv("SUPABASE_URL", "https://example.supabase.co");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "sb_secret_fake");
  vi.stubGlobal("fetch", async () => Response.json({ contents: ["PROFILE\nA complete source profile."], piiRedactionEnabled: true }));
  generate.mockResolvedValue({
    output: { name: "Maya Reed", summary: "x".repeat(2001), experience: [], education: [], projects: [], skills: [] },
    usage: { inputTokens: 10, outputTokens: 30 },
  });

  let caught: unknown;
  try {
    await generatePreparedPortfolioDraft("10000000-0000-4000-8000-000000000003", AbortSignal.timeout(1000));
  } catch (error) {
    caught = error;
  }
  expect(caught).toBeInstanceOf(Error);
  expect((caught as Error).message).toContain("did not meet the profile field or privacy checks after a retry");
  expect((caught as Error).message).not.toContain("x".repeat(50));
  expect(generate).toHaveBeenCalledTimes(2);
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
