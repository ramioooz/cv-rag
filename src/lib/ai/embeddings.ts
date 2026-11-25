import { type GoogleEmbeddingModelOptions } from "@ai-sdk/google";
import { embed, embedMany } from "ai";
import { embeddingModelId, embeddingProviderId, embeddingDimensions, getEmbeddingModel } from "./provider-registry";
import { resolveEmbeddingApiKey } from "./provider-settings";
import { recordProviderUsage } from "./usage-limits";

export { embeddingDimensions, embeddingModelId } from "./provider-registry";

function options(taskType: "RETRIEVAL_QUERY" | "RETRIEVAL_DOCUMENT") {
  return {
    google: { taskType, outputDimensionality: embeddingDimensions } satisfies GoogleEmbeddingModelOptions,
  };
}

function validateEmbedding(vector: number[]): number[] {
  if (vector.length !== embeddingDimensions || !vector.every(Number.isFinite)
      || !vector.some((value) => value !== 0)) {
    throw new Error(`Expected a nonzero embedding with ${embeddingDimensions} finite values`);
  }
  return vector;
}

export async function embedQuery(value: string, abortSignal?: AbortSignal): Promise<number[]> {
  const model = getEmbeddingModel(await resolveEmbeddingApiKey());
  const { embedding, usage } = await embed({
    model,
    value,
    abortSignal,
    providerOptions: options("RETRIEVAL_QUERY"),
    maxRetries: 0,
  });
  await recordProviderUsage(embeddingProviderId, embeddingModelId, usage.tokens);
  return validateEmbedding(embedding);
}

export async function embedResumeChunks(values: string[], abortSignal?: AbortSignal): Promise<number[][]> {
  if (values.length === 0) return [];

  const model = getEmbeddingModel(await resolveEmbeddingApiKey());
  const { embeddings, usage } = await embedMany({
    model,
    values,
    abortSignal,
    providerOptions: options("RETRIEVAL_DOCUMENT"),
    maxRetries: 0,
  });
  await recordProviderUsage(embeddingProviderId, embeddingModelId, usage.tokens);
  if (embeddings.length !== values.length) {
    throw new Error("Embedding provider returned an unexpected number of vectors");
  }
  return embeddings.map(validateEmbedding);
}
