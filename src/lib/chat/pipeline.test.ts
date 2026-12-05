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
    expect(send.mock.calls.every(([url]) => new URL(String(url)).hostname === "database.test")).toBe(true);
    expect(send.mock.calls.filter(([url]) => new URL(String(url)).pathname.endsWith("admit_provider_request"))).toHaveLength(1);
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
  expect(JSON.parse(String(cooldown?.[1]?.body))).toEqual({ p_provider: "google", p_model: "test-model", p_seconds: 17 });
  expect(send.mock.calls.every(([url]) => !/billing|projects\//.test(String(url)))).toBe(true);
});

it("fails closed through shared admission when no saved or environment budget is configured", async () => {
  const { guardedProviderFetch } = await import("../ai/provider");
  vi.stubEnv("PROVIDER_CHAT_RPM", "");
  send.mockResolvedValue(new Response("budget unavailable", { status: 503 }));
  await expect(guardedProviderFetch("chat", "test-model")("https://generativelanguage.googleapis.com/v1beta/models/test-model:generateContent", { method: "POST" })).rejects.toThrow();
  expect(send).toHaveBeenCalledTimes(1);
  expect(new URL(String(send.mock.calls[0][0])).hostname).toBe("database.test");
  expect(JSON.parse(String(send.mock.calls[0][1]?.body))).toMatchObject({ p_minute_limit: null, p_day_limit: 100 });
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

it("bounds multilingual history by characters across the complete conversation", async () => {
  const { boundedHistory } = await import("./query");
  const history = Array.from({length:5}, () => ({role:"user" as const,content:"😀".repeat(900)}));
  expect(boundedHistory(history).reduce((sum, item) => sum + Array.from(item.content).length, 0)).toBe(2400);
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

it("retains database stemmed matches even when local term matching differs", async () => {
  const { buildSearchQuery } = await import("./query");
  const { rankEvidence } = await import("./rerank");
  expect(rankEvidence([{id:"stem",ingestion_id:"resume",chunk_index:0,metadata:{},similarity:0.5,lexical_rank:1,content:"Managed teams."}],buildSearchQuery("Management?"))).toHaveLength(1);
});

it("preserves a valid answer while dropping unsupported, repeated and wrong-time suggestions", async () => {
  const { validateResumeResponse } = await import("./response");
  const chunks=[{id:"past",content:"EXPERIENCE\nAssociate | Former Services\n2020 - 2022\n\nPrepared cash-flow reports."}];
  const response=validateResumeResponse({answer:"Worked in finance.",suggestions:[
    {question:"What is the current role at Former Services?",focus:"Former Services",evidence:[{id:"past",quote:"Prepared cash-flow reports."}]},
    {question:"What reports were prepared?",focus:"reports",evidence:[{id:"unknown",quote:"Prepared cash-flow reports."}]},
  ]},chunks,[]);
  expect(response).toEqual({answer:"Worked in finance.",suggestions:[]});
  expect(validateResumeResponse({answer:"Valid answer.",suggestions:"bad"},chunks,[])).toEqual({answer:"Valid answer.",suggestions:[]});
});

it("allows a source-supported question and withholds copied instructions or private information", async () => {
  const { validateResumeResponse } = await import("./response");
  const chunks=[{id:"skills",content:"SKILLS\nDeveloped systems with TypeScript and SQL."}];
  const draft={answer:"Worked on systems.",suggestions:[{question:"Which systems used TypeScript?",focus:"TypeScript",evidence:[{id:"skills",quote:"Developed systems with TypeScript and SQL."}]}]};
  expect(validateResumeResponse(draft,chunks,[]).suggestions).toEqual(["Which systems used TypeScript?"]);
  expect(validateResumeResponse(draft,chunks,["Which systems used TypeScript?"]).suggestions).toEqual([]);
  const wrongEmployer = {...draft,suggestions:[{question:"Which systems used TypeScript at Other Corp?",focus:"TypeScript",evidence:[{id:"skills",quote:"Developed systems with TypeScript and SQL."}]}]};
  expect(validateResumeResponse(wrongEmployer,chunks,[]).suggestions).toEqual([]);
  expect(validateResumeResponse({answer:"Email alex@example.test",suggestions:[]},chunks,[]).answer).toBe("I don't have that information.");
});
