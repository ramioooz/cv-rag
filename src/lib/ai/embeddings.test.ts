import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const usageMocks = vi.hoisted(() => ({ recordProviderUsage: vi.fn(), recordUsageEvent: vi.fn() }));
import { embedQuery, embedResumeChunks } from "./embeddings";

vi.mock("./usage-limits", () => ({
  admitProviderRequest: async () => {},
  recordProviderUsage: usageMocks.recordProviderUsage,
  recordProviderCooldown: async () => {},
}));
vi.mock("../analytics/metering", () => ({ recordUsageEvent: usageMocks.recordUsageEvent }));
vi.mock("./provider-settings", () => ({
  getActiveEmbeddingConfiguration: async () => ({ provider: "google", model: "gemini-embedding-001", dimensions: 768 }),
  resolveEmbeddingApiKey: async () => "test-key",
}));

const fetchMock = vi.fn();
const values = Array.from({ length: 768 }, () => 0.25);
const voyageValues = Array.from({ length: 1024 }, () => 0.125);

beforeEach(() => {
  vi.stubEnv("GOOGLE_GENERATIVE_AI_API_KEY", "test-key");
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockReset();
  vi.clearAllMocks();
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

describe("Voyage embeddings", () => {
  const configuration = { provider: "voyage", model: "voyage-4-lite", dimensions: 1024 } as never;

  it("sends a query to the Atlas endpoint with query input type and selected dimensions", async () => {
    fetchMock.mockResolvedValue(Response.json({ object: "list", data: [{ object: "embedding", embedding: voyageValues, index: 0 }], model: "voyage-4-lite", usage: { total_tokens: 4 } }));
    expect(await embedQuery("What languages are listed?", undefined, configuration)).toEqual(voyageValues);
    expect(sentRequest()).toEqual({
      url: "https://ai.mongodb.com/v1/embeddings",
      body: { input: ["What languages are listed?"], input_type: "query", model: "voyage-4-lite", output_dimension: 1024 },
    });
    expect(fetchMock.mock.calls[0][1].headers).toMatchObject({ Authorization: "Bearer test-key" });
  });

  it("embeds résumé chunks with document input type", async () => {
    fetchMock.mockResolvedValue(Response.json({ object: "list", data: [
      { object: "embedding", embedding: voyageValues, index: 0 }, { object: "embedding", embedding: voyageValues, index: 1 },
    ], model: "voyage-4-lite", usage: { total_tokens: 8 } }));
    expect(await embedResumeChunks(["First chunk", "Second chunk"], undefined, configuration)).toEqual([voyageValues, voyageValues]);
    expect(sentRequest().body).toMatchObject({ input: ["First chunk", "Second chunk"], input_type: "document", output_dimension: 1024 });
  });

  it("rejects a response that identifies a different model before recording success", async () => {
    fetchMock.mockResolvedValue(Response.json({ object: "list", data: [{ object: "embedding", embedding: voyageValues, index: 0 }], model: "voyage-3.5", usage: { total_tokens: 4 } }));
    await expect(embedQuery("test query", undefined, configuration)).rejects.toThrow(/model/);
    expect(usageMocks.recordProviderUsage).not.toHaveBeenCalled();
    expect(usageMocks.recordUsageEvent).toHaveBeenCalledWith(expect.objectContaining({
      eventType: "embedding_request", provider: "voyage", model: "voyage-4-lite", outcome: "failure",
    }));
  });

  it("restores provider result order and rejects vectors with the wrong dimension", async () => {
    const second = voyageValues.map(value => value * 2);
    fetchMock.mockResolvedValueOnce(Response.json({ object: "list", data: [
      { object: "embedding", embedding: second, index: 1 }, { object: "embedding", embedding: voyageValues, index: 0 },
    ], model: "voyage-4-lite", usage: { total_tokens: 8 } }));
    expect(await embedResumeChunks(["First chunk", "Second chunk"], undefined, configuration)).toEqual([voyageValues, second]);

    fetchMock.mockResolvedValueOnce(Response.json({ object: "list", data: [{ object: "embedding", embedding: [0.5], index: 0 }], model: "voyage-4-lite", usage: { total_tokens: 1 } }));
    await expect(embedQuery("test query", undefined, configuration)).rejects.toThrow(/1024/);
  });
});
