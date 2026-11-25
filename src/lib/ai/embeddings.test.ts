import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { embedQuery, embedResumeChunks } from "./embeddings";

vi.mock("./usage-limits", () => ({
  admitProviderRequest: async () => {},
  recordProviderUsage: async () => {},
  recordProviderCooldown: async () => {},
}));
vi.mock("./provider-settings", () => ({
  getActiveEmbeddingConfiguration: async () => ({ provider: "google", model: "gemini-embedding-001", dimensions: 768 }),
  resolveEmbeddingApiKey: async () => "test-key",
}));

const fetchMock = vi.fn();
const values = Array.from({ length: 768 }, () => 0.25);

beforeEach(() => {
  vi.stubEnv("GOOGLE_GENERATIVE_AI_API_KEY", "test-key");
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockReset();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

function sentRequest() {
  const [url, init] = fetchMock.mock.calls[0];
  return { url: String(url), body: JSON.parse(init.body) };
}

describe("Gemini embeddings", () => {
  it("sends a 768-dimensional retrieval query using the configured model", async () => {
    fetchMock.mockResolvedValue(Response.json({ embedding: { values } }));
    expect(await embedQuery("What languages are listed?")).toEqual(values);
    expect(sentRequest()).toMatchObject({
      url: expect.stringContaining("gemini-embedding-001:embedContent"),
      body: { outputDimensionality: 768, taskType: "RETRIEVAL_QUERY" },
    });
  });

  it("uses document retrieval mode for resume chunks", async () => {
    fetchMock.mockResolvedValue(Response.json({ embeddings: [{ values }, { values }] }));
    expect(await embedResumeChunks(["First chunk", "Second chunk"])).toEqual([values, values]);
    expect(sentRequest().body.requests).toEqual([
      expect.objectContaining({ outputDimensionality: 768, taskType: "RETRIEVAL_DOCUMENT" }),
      expect.objectContaining({ outputDimensionality: 768, taskType: "RETRIEVAL_DOCUMENT" }),
    ]);
  });

  it("rejects an embedding with a dimension incompatible with the database", async () => {
    fetchMock.mockResolvedValue(Response.json({ embedding: { values: [0.25] } }));
    await expect(embedQuery("test query")).rejects.toThrow(/768/);
  });
});
