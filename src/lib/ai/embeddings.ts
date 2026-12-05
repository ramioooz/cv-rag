import { embed, embedMany } from "ai";
import { embeddingProviderOptions, getEmbeddingModel, type EmbeddingConfiguration } from "./provider-registry";
import { getActiveEmbeddingConfiguration, resolveEmbeddingApiKey } from "./provider-settings";
import { recordProviderUsage } from "./usage-limits";

export async function embedQuery(value: string, abortSignal?: AbortSignal, selected?: EmbeddingConfiguration): Promise<number[]> {
  const configuration = selected ?? await getActiveEmbeddingConfiguration();
  const model = getEmbeddingModel(configuration, await resolveEmbeddingApiKey(configuration));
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
  const model = getEmbeddingModel(configuration, await resolveEmbeddingApiKey(configuration));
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
