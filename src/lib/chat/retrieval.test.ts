import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { diagnoseResumeContext, retrieveResumeContext } from "./retrieval";

const { embed } = vi.hoisted(() => ({ embed: vi.fn() }));
vi.mock("../ai/embeddings", () => ({ embedQuery: embed }));
const send = vi.fn();
const vector = [1, ...Array<number>(767).fill(0)];

beforeEach(() => {
  embed.mockReset().mockResolvedValue(vector);
  vi.stubGlobal("fetch", send.mockReset());
  vi.stubEnv("SUPABASE_URL", "https://example.supabase.co");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "sb_secret_fake");
  vi.stubEnv("RESUME_MIN_SIMILARITY", undefined);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it("embeds the question and asks Supabase for up to five matching chunks", async () => {
  const chunk = {
    id: "chunk-1", ingestion_id: "resume-1", chunk_index: 0,
    content: "Built APIs", metadata: { section: "Experience", page: 1 }, similarity: 0.91,
  };
  send.mockResolvedValue(Response.json([chunk]));
  const signal = new AbortController().signal;
  await expect(retrieveResumeContext("What did you build?", { signal })).resolves.toEqual({
    chunks: [chunk], embedding: vector, threshold: 0.65, limit: 5,
  });
  expect(embed).toHaveBeenCalledWith("What did you build?", signal);
  const [[url, options]] = send.mock.calls;
  expect(new URL(url).pathname).toBe("/rest/v1/rpc/match_reviewed_chunks");
  expect(options.signal).toBe(signal);
  expect(JSON.parse(options.body)).toEqual({
    p_query_embedding: vector,
    p_min_similarity: 0.65,
    p_match_count: 5,
  });
});

it.each([
  "Unrelated question",
  "Does he have less than 5 years of Python experience?",
  "How many years of experience does she have with databases?",
  "Does he have less than 5 years of experience since 2020?",
])("preserves an empty result without broadening scoped questions: %s", async (question) => {
  vi.stubEnv("RESUME_MIN_SIMILARITY", "0.82");
  send.mockResolvedValue(Response.json([]));
  expect((await retrieveResumeContext(question)).chunks).toEqual([]);
  expect(embed).toHaveBeenCalledOnce();
  expect(JSON.parse(send.mock.calls[0][1].body).p_min_similarity).toBe(0.82);
});

it("rejects an invalid threshold before incurring embedding work", async () => {
  vi.stubEnv("RESUME_MIN_SIMILARITY", "2");
  await expect(retrieveResumeContext("What did you build?")).rejects.toThrow("RESUME_MIN_SIMILARITY");
  expect(embed).not.toHaveBeenCalled();
  expect(send).not.toHaveBeenCalled();
});

it("does not treat database failures as an empty retrieval result", async () => {
  send.mockResolvedValue(new Response("private database details", { status: 500 }));
  await expect(retrieveResumeContext("Does he have less than 5 years of experience?")).rejects.toThrow("Resume retrieval is unavailable");
  expect(send).toHaveBeenCalledOnce();
});

const summary = {
  id: "summary-1", ingestion_id: "resume-1", chunk_index: 0,
  content: "Senior engineer with 10 years of professional experience.", metadata: { page: 1 }, similarity: 0.91,
};

it.each([
  { mode: "public", question: "does he have less than 5 years of experience ?" },
  { mode: "diagnostic", question: "Does Alex Example have at least ten years of professional experience?" },
])("retries an empty overall-duration search in the $mode path", async ({ mode, question }) => {
  send.mockResolvedValueOnce(Response.json(mode === "public" ? [] : { activeResumeId: "resume-1", chunks: [] }))
    .mockResolvedValueOnce(Response.json(mode === "public" ? [summary] : { activeResumeId: "resume-1", chunks: [summary] }));
  const signal = new AbortController().signal;
  const options = { signal, threshold: 0.72, limit: 2 };
  const result = mode === "public" ? await retrieveResumeContext(question, options) : await diagnoseResumeContext(question, options);
  expect(result.chunks).toEqual([summary]);
  expect(embed.mock.calls).toEqual([
    [question, signal], ["How many years of professional experience does the resume state?", signal],
  ]);
  expect(send).toHaveBeenCalledTimes(2);
  for (const [url, init] of send.mock.calls) {
    expect(url.pathname).toBe(`/rest/v1/rpc/${mode === "public" ? "match_reviewed_chunks" : "diagnose_reviewed_resume"}`);
    expect(JSON.parse(init.body)).toMatchObject({ p_min_similarity: 0.72, p_match_count: 2 });
    expect(init.signal).toBe(signal);
  }
});

it("uses existing duration evidence without spending another retrieval query", async () => {
  send.mockResolvedValueOnce(Response.json([summary]));
  expect((await retrieveResumeContext("Does she have over 5 years of experience?")).chunks).toEqual([summary]);
  expect(embed).toHaveBeenCalledOnce();
  expect(send).toHaveBeenCalledOnce();
});

it("stops after one retry when the resume still provides no duration evidence", async () => {
  send.mockImplementation(async () => Response.json([]));
  expect((await retrieveResumeContext("How many years of experience does she have?")).chunks).toEqual([]);
  expect(embed).toHaveBeenCalledTimes(2);
  expect(send).toHaveBeenCalledTimes(2);
});

it("does not hide malformed diagnostic results behind a retry", async () => {
  send.mockResolvedValueOnce(Response.json({ chunks: [] }));
  await expect(diagnoseResumeContext("Does he have less than 5 years of experience?", {}))
    .rejects.toThrow("Resume diagnostics returned an invalid result.");
  expect(send).toHaveBeenCalledOnce();
});

it("keeps private text out of query embedding and strips arbitrary diagnostic metadata", async () => {
  send.mockResolvedValue(Response.json([{
    id: "chunk-1", ingestion_id: "resume-1", chunk_index: 0, similarity: 0.9,
    content: "Built APIs. alex@example.test",
    metadata: { page: 1, section: "alex@example.test", slug: "skills-1", extra: "alex@example.test" },
  }]));
  const { chunks: matches } = await retrieveResumeContext("Is alex@example.test listed?");
  expect(embed).toHaveBeenCalledWith("Is [redacted email] listed?", undefined);
  expect(matches[0].metadata).toEqual({ page: 1, section: "[redacted email]", slug: "skills-1" });
  expect(JSON.stringify(matches)).not.toContain("alex@example.test");
});
