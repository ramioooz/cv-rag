import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { POST } from "./route";

vi.mock("../../../lib/ai/provider-settings", () => ({
  getActiveChatConfiguration: async () => ({ provider: "google", model: "gemini-3.1-flash-lite" }),
  getActiveEmbeddingConfiguration: async () => ({ provider: "google", model: "gemini-embedding-001", dimensions: 768 }),
  resolveActiveChatModel: async () => ({ provider: "google", model: "gemini-3.1-flash-lite", apiKey: "test-key" }),
  resolveEmbeddingApiKey: async () => "test-key",
}));

const embedding = [1, ...Array<number>(767).fill(0)];
const chunk = {
  id: "10000000-0000-4000-8000-000000000001",
  ingestion_id: "20000000-0000-4000-8000-000000000001",
  chunk_index: 0,
  content: "Built TypeScript APIs. Optimized SQL queries.",
  metadata: {},
  similarity: 0.9,
};
const entryId = "30000000-0000-4000-8000-000000000001";
const send = vi.fn<(url: URL | string, options?: RequestInit) => Promise<Response>>();

beforeEach(() => {
  send.mockReset();
  vi.stubGlobal("fetch", send);
  vi.stubEnv("NODE_ENV", "development");
  vi.stubEnv("VERCEL", undefined);
  vi.stubEnv("CHAT_TRUSTED_IP_HEADER", undefined);
  vi.stubEnv("IP_HASH_SALT", "test-key-at-least-32-bytes-long!!");
  vi.stubEnv("SUPABASE_URL", "https://example.supabase.co");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "sb_secret_fake");
  vi.stubEnv("GOOGLE_GENERATIVE_AI_API_KEY", "test-key");
  vi.stubEnv("SEMANTIC_CACHE_ENABLED", "true");
  vi.stubEnv("PROVIDER_CHAT_RPM", "10");
  vi.stubEnv("PROVIDER_CHAT_RPD", "100");
  vi.stubEnv("PROVIDER_EMBEDDING_RPM", "10");
  vi.stubEnv("PROVIDER_EMBEDDING_RPD", "100");
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

function mockServices(initialAnswer: string | null, finishReason = "STOP") {
  let savedAnswer = initialAnswer;
  send.mockImplementation(async (url, options) => {
    switch (new URL(url).pathname.split("/").at(-1)) {
      case "answer_cache_settings":
        return Response.json([{ enabled: true }]);
      case "check_rate_limit":
      case "touch_semantic_answer":
      case "record_provider_usage":
        return Response.json(true);
      case "portfolio_analytics_events":
        return new Response(null, { status: 201 });
      case "admit_provider_request":
        return Response.json({allowed:true});
      case "gemini-embedding-001:embedContent":
        return Response.json({ embedding: { values: embedding } });
      case "retrieve_hybrid_resume":
        return Response.json({activeResumeId:chunk.ingestion_id,chunks:[chunk]});
      case "lookup_semantic_answer":
        return Response.json(savedAnswer ? [{ id: entryId, answer: savedAnswer }] : []);
      case "store_semantic_answer":
        savedAnswer = JSON.parse(String(options?.body)).p_answer;
        return Response.json(true);
      case "gemini-3.1-flash-lite:streamGenerateContent": {
        const draft = { elements: [
          { text: "Built TypeScript APIs.", suggestions: [] },
          { text: "", suggestions: [{ question: "Which SQL queries were optimized?", focus: "SQL", evidence: [{ id: chunk.id, quote: "Optimized SQL queries." }] }] },
        ] };
        const event = { candidates: [{ content: { role: "model", parts: [{ text: JSON.stringify(draft) }] }, finishReason }] };
        return new Response(`data: ${JSON.stringify(event)}\n\n`, {
          headers: { "Content-Type": "text/event-stream" },
        });
      }
      default:
        throw new Error("Unexpected service call");
    }
  });
}

async function chat(content: string, history: { role: string; content: string }[] = []) {
  const response = await POST(new Request("https://portfolio.test/api/chat", {
    method: "POST",
    body: JSON.stringify({ messages: [...history, { role: "user", content }] }),
  }));
  expect(response.headers.get("x-vercel-ai-ui-message-stream")).toBe("v1");
  return response.text();
}

function answerText(body: string) {
  return body.split("\n")
    .filter(line => line.startsWith("data: {"))
    .map(line => JSON.parse(line.slice(6)))
    .filter(event => event.type === "text-delta")
    .map(event => event.delta)
    .join("");
}

function callsTo(endpoint: string) {
  return send.mock.calls.filter(([url]) => new URL(url).pathname.endsWith(endpoint));
}

it("reuses a completed answer for equivalent first-turn wording with one embedding per request", async () => {
  mockServices(null);
  expect(answerText(await chat("What are your skills?"))).toBe("Built TypeScript APIs.");
  const cached = await chat("Can you summarize your skills?");
  expect(answerText(cached)).toBe("Built TypeScript APIs.");
  expect(cached).toContain('"type":"data-suggestions"');
  expect(cached).toContain("Which SQL queries were optimized?");

  expect(callsTo("check_rate_limit")).toHaveLength(2);
  expect(callsTo(":embedContent")).toHaveLength(2);
  expect(callsTo(":streamGenerateContent")).toHaveLength(1);
  expect(callsTo("admit_provider_request")).toHaveLength(3);
  expect(callsTo("/store_semantic_answer")).toHaveLength(1);
  expect(callsTo("/touch_semantic_answer")).toHaveLength(1);
  const events = callsTo("/portfolio_analytics_events").map(([, options]) => JSON.parse(String(options?.body)));
  expect(events).toEqual(expect.arrayContaining([
    expect.objectContaining({ source: "public", event_type: "chat_request", outcome: "cache_hit", estimated_cost_usd: 0 }),
    expect.objectContaining({ source: "public", event_type: "chat_request", outcome: "success", input_tokens: null, estimated_cost_usd: null }),
  ]));
  const lookups = callsTo("/lookup_semantic_answer");
  expect(lookups).toHaveLength(2);
  const payload = JSON.parse(String(lookups[1][1]?.body));
  expect(payload.p_query_embedding).toEqual(embedding);
  expect(payload.p_evidence_ids).toEqual([chunk.id]);
  expect(payload.p_resume_id).toBe(chunk.ingestion_id);
});

it("withholds unsafe cached content and does not store a truncated replacement", async () => {
  mockServices("Contact alex@example.test.", "MAX_TOKENS");
  const body = await chat("What are your skills?");
  expect(answerText(body)).not.toContain("alex@example.test");
  expect(callsTo("/lookup_semantic_answer")).toHaveLength(1);
  expect(callsTo(":streamGenerateContent")).toHaveLength(1);
  expect(callsTo("/touch_semantic_answer")).toHaveLength(0);
  expect(callsTo("/store_semantic_answer")).toHaveLength(0);
});

it("reuses a standalone answer within a conversation", async () => {
  mockServices(null);
  const first = answerText(await chat("What are your skills?"));
  const second = answerText(await chat("What are your skills?", [
    { role: "user", content: "What are your skills?" },
    { role: "assistant", content: first },
  ]));
  expect(second).toBe(first);
  expect(callsTo(":streamGenerateContent")).toHaveLength(1);
});

it("does not use the shared cache for contextual follow-ups", async () => {
  mockServices(null);
  await chat("Which of those did you use most?", [
    { role: "user", content: "What are your skills?" },
    { role: "assistant", content: "Built TypeScript APIs." },
  ]);
  expect(callsTo("/lookup_semantic_answer")).toHaveLength(0);
});
