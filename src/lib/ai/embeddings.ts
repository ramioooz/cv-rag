import { embed, embedMany } from "ai";
import { embeddingProviderOptions, getEmbeddingModel, type EmbeddingConfiguration } from "./provider-registry";
import { getActiveEmbeddingConfiguration, resolveEmbeddingApiKey } from "./provider-settings";
import { recordProviderUsage } from "./usage-limits";
import { guardedProviderFetch } from "./provider";

export async function embedQuery(value: string, abortSignal?: AbortSignal, selected?: EmbeddingConfiguration): Promise<number[]> {
  const configuration = selected ?? await getActiveEmbeddingConfiguration();
  const apiKey = await resolveEmbeddingApiKey(configuration);
  if (configuration.provider === "voyage") {
    const result = await embedWithVoyage([value], "query", configuration, apiKey, abortSignal);
    await recordProviderUsage(configuration.provider, configuration.model, result.tokens);
    return validateEmbedding(result.embeddings[0], configuration);
  }
  const model = getEmbeddingModel(configuration, apiKey);
  const { embedding, usage } = await embed({
    model,
    value,
    abortSignal,
    providerOptions: embeddingProviderOptions(configuration, "RETRIEVAL_QUERY"),
    maxRetries: 0,
  });
  await recordProviderUsage(configuration.provider, configuration.model, usage.tokens ?? null);
  return validateEmbedding(embedding, configuration);
}

export async function embedResumeChunks(values: string[], abortSignal?: AbortSignal, selected?: EmbeddingConfiguration): Promise<number[][]> {
  if (values.length === 0) return [];
  const configuration = selected ?? await getActiveEmbeddingConfiguration();
  const apiKey = await resolveEmbeddingApiKey(configuration);
  if (configuration.provider === "voyage") {
    const result = await embedWithVoyage(values, "document", configuration, apiKey, abortSignal);
    await recordProviderUsage(configuration.provider, configuration.model, result.tokens);
    if (result.embeddings.length !== values.length) throw new Error("Embedding provider returned an unexpected number of vectors");
    return result.embeddings.map(vector => validateEmbedding(vector, configuration));
  }
  const model = getEmbeddingModel(configuration, apiKey);
  const { embeddings, usage } = await embedMany({
    model,
    values,
    abortSignal,
    providerOptions: embeddingProviderOptions(configuration, "RETRIEVAL_DOCUMENT"),
    maxRetries: 0,
  });
  await recordProviderUsage(configuration.provider, configuration.model, usage.tokens ?? null);
  if (embeddings.length !== values.length) throw new Error("Embedding provider returned an unexpected number of vectors");
  return embeddings.map(vector => validateEmbedding(vector, configuration));
}

export async function testEmbeddingConfiguration(configuration: EmbeddingConfiguration, apiKey: string) {
  if (configuration.provider === "voyage") {
    const result = await embedWithVoyage(["embedding connection check"], "query", configuration, apiKey, AbortSignal.timeout(15_000));
    validateEmbedding(result.embeddings[0], configuration);
    return result.tokens;
  }
  const { embedding, usage } = await embed({
    model: getEmbeddingModel(configuration, apiKey),
    value: "embedding connection check",
    providerOptions: embeddingProviderOptions(configuration, "RETRIEVAL_QUERY"),
    maxRetries: 0,
    abortSignal: AbortSignal.timeout(15_000),
  });
  validateEmbedding(embedding, configuration);
  return usage.tokens;
}

function validateEmbedding(vector: number[], configuration: EmbeddingConfiguration): number[] {
  if (vector.length !== configuration.dimensions || !vector.every(Number.isFinite)
      || !vector.some((value) => value !== 0)) {
    throw new Error(`Expected a nonzero embedding with ${configuration.dimensions} finite values`);
  }
  return vector;
}

type VoyageInputType = "query" | "document";
type VoyageEmbeddingResult = { embeddings: number[][]; tokens: number | null };
const VOYAGE_EMBEDDINGS_URL = "https://ai.mongodb.com/v1/embeddings";
const VOYAGE_MAX_INPUTS = 1000;

async function embedWithVoyage(values: string[], inputType: VoyageInputType, configuration: EmbeddingConfiguration,
  apiKey: string, abortSignal?: AbortSignal): Promise<VoyageEmbeddingResult> {
  const vectors: number[][] = [];
  let totalTokens = 0;
  let hasTokenUsage = true;
  const fetchVoyage = guardedProviderFetch("voyage", "embedding", configuration.model);

  for (let offset = 0; offset < values.length; offset += VOYAGE_MAX_INPUTS) {
    const input = values.slice(offset, offset + VOYAGE_MAX_INPUTS);
    const response = await fetchVoyage(VOYAGE_EMBEDDINGS_URL, {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ input, input_type: inputType, model: configuration.model, output_dimension: configuration.dimensions }),
      ...(abortSignal ? { signal: abortSignal } : {}),
    });

    if (!response.ok) {
      let detail = "The embedding request failed.";
      try {
        const body: unknown = await response.json();
        if (isRecord(body) && typeof body.detail === "string") detail = body.detail.slice(0, 500);
      } catch { /* Keep the generic provider error when its response is not JSON. */ }
      throw new Error(`Voyage embeddings request failed (${response.status}): ${detail}`);
    }

    let body: unknown;
    try { body = await response.json(); }
    catch { throw new Error("Voyage embeddings response was not valid JSON."); }
    if (!isRecord(body) || !Array.isArray(body.data) || body.data.length !== input.length) {
      throw new Error("Voyage embeddings response contained an unexpected number of vectors.");
    }

    const batchVectors = new Array<number[]>(input.length);
    for (const item of body.data) {
      if (!isRecord(item) || !Number.isSafeInteger(item.index) || (item.index as number) < 0
          || (item.index as number) >= input.length || batchVectors[item.index as number] !== undefined
          || !Array.isArray(item.embedding) || !item.embedding.every(value => typeof value === "number" && Number.isFinite(value))) {
        throw new Error("Voyage embeddings response contained an invalid vector.");
      }
      batchVectors[item.index as number] = item.embedding as number[];
    }
    if (batchVectors.some(vector => vector === undefined)) throw new Error("Voyage embeddings response omitted a vector.");
    vectors.push(...batchVectors);

    const tokens = isRecord(body.usage) ? body.usage.total_tokens : undefined;
    if (Number.isSafeInteger(tokens) && (tokens as number) >= 0) totalTokens += tokens as number;
    else hasTokenUsage = false;
  }
  return { embeddings: vectors, tokens: hasTokenUsage ? totalTokens : null };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
