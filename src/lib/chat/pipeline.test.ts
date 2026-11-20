import { afterEach, beforeEach, expect, it, vi } from "vitest";

const send = vi.fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>();
beforeEach(() => {
  vi.stubGlobal("fetch", send.mockReset());
  vi.stubEnv("SUPABASE_URL", "https://database.test");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "sb_secret_test");
  vi.stubEnv("PROVIDER_CHAT_RPM", "10");
  vi.stubEnv("PROVIDER_CHAT_RPD", "100");
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

it("denies exhausted or malformed shared admission before any provider dispatch", async () => {
  const { guardedProviderFetch } = await import("../ai/provider");
  const request = guardedProviderFetch("chat", "test-model");
  for (const body of [{ allowed: false, retryAfter: 60 }, { allowed: "yes" }]) {
    send.mockReset().mockResolvedValue(Response.json(body));
    await expect(request("https://generativelanguage.googleapis.com/v1beta/models/test-model:generateContent", { method: "POST" })).rejects.toThrow();
    expect(send.mock.calls.map(([url]) => new URL(String(url)).hostname)).toEqual(["database.test"]);
  }
});

it("dispatches once after shared admission and records a quota cooldown without retrying", async () => {
  const { guardedProviderFetch } = await import("../ai/provider");
  send.mockImplementation(async (url) => new URL(String(url)).hostname === "database.test"
    ? Response.json(new URL(String(url)).pathname.endsWith("admit_provider_request") ? { allowed: true } : true)
    : Response.json({ error: { details: [{ retryDelay: "17s" }] } }, { status: 429 }));
  const response = await guardedProviderFetch("chat", "test-model")(
    "https://generativelanguage.googleapis.com/v1beta/models/test-model:generateContent", { method: "POST" },
  );
  expect(response.status).toBe(429);
  expect(send.mock.calls.filter(([url]) => new URL(String(url)).hostname === "generativelanguage.googleapis.com")).toHaveLength(1);
  const cooldown = send.mock.calls.find(([url]) => new URL(String(url)).pathname.endsWith("set_provider_cooldown"));
  expect(JSON.parse(String(cooldown?.[1]?.body))).toEqual({ p_model: "test-model", p_seconds: 17 });
  expect(send.mock.calls.every(([url]) => !/billing|projects\//.test(String(url)))).toBe(true);
});

it("requires explicit valid budgets instead of silently allowing unconfigured requests", async () => {
  const { guardedProviderFetch } = await import("../ai/provider");
  vi.stubEnv("PROVIDER_CHAT_RPM", "");
  await expect(guardedProviderFetch("chat", "test-model")("https://generativelanguage.googleapis.com/v1beta/models/test-model:generateContent", { method: "POST" })).rejects.toThrow();
  expect(send).not.toHaveBeenCalled();
});

it("rejects a different model before dispatch instead of permitting an unbudgeted fallback", async () => {
  const { guardedProviderFetch } = await import("../ai/provider");
  send.mockResolvedValue(Response.json({ allowed: true }));
  await expect(guardedProviderFetch("chat", "test-model")("https://generativelanguage.googleapis.com/v1beta/models/other-model:generateContent", { method: "POST" })).rejects.toThrow();
  expect(send).not.toHaveBeenCalled();
});

it("uses bounded conversational context for search without altering the original question", async () => {
  const { buildSearchQuery } = await import("./query");
  const query = buildSearchQuery("Does she have less than five years?", [
    { role: "user", content: "Tell me about Elena's classroom teaching." },
    { role: "assistant", content: "She taught English and humanities." },
  ]);
  expect(query.question).toBe("Does she have less than five years?");
  expect(query.embeddingText).toContain("classroom teaching");
  expect(query.embeddingText).toContain("English and humanities");
  expect(query.currentTerms).toContain("years");
  expect(query.lexicalText).toContain("classroom");
  expect(buildSearchQuery("Question", [{ role: "user", content: "x".repeat(20_000) }]).embeddingText.length).toBeLessThanOrEqual(2000);
});

it("retains lexical evidence below the old vector floor and selects bounded whole chunks", async () => {
  const { buildSearchQuery } = await import("./query");
  const { rankEvidence } = await import("./rerank");
  const source = (id: string, content: string, similarity: number) => ({ id, ingestion_id: "resume", chunk_index: 0, metadata: {}, content, similarity });
  const chunks = rankEvidence([
    source("unrelated", "Painting landscapes.", 0.4),
    source("right", "Teacher | Example School | 2020 - Present\nTeaches English.", 0.64),
    source("copy", "Teacher | Example School | 2020 - Present\nTeaches English.", 0.63),
  ], buildSearchQuery("Where did the English teacher work?"));
  expect(chunks.map(chunk => chunk.id)).toEqual(["right"]);
  expect(chunks[0].content).toContain("2020 - Present");
});

it("finds relevant terms late in a long entry rather than inspecting only its header", async () => {
  const { buildSearchQuery } = await import("./query");
  const { rankEvidence } = await import("./rerank");
  const content = Array.from({ length: 60 }, (_, index) => `word${index}`).join(" ") + "\nMedical licensing";
  expect(rankEvidence([{ id: "late", ingestion_id: "resume", chunk_index: 0, metadata: {}, similarity: 0.5, content }], buildSearchQuery("Medical licensing?"))).toHaveLength(1);
});
