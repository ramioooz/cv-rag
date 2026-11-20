import { type GoogleEmbeddingModelOptions } from "@ai-sdk/google";
import { embed, embedMany } from "ai";
import { embeddingModelId, embeddingProvider } from "./provider";
import { recordProviderUsage } from "./usage-limits";

export const embeddingDimensions = 768;
export { embeddingModelId } from "./provider";
const embeddingModel = embeddingProvider.embedding(embeddingModelId);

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
  const { embedding, usage } = await embed({
    model: embeddingModel,
    value,
    abortSignal,
    providerOptions: options("RETRIEVAL_QUERY"),
    maxRetries: 0,
  });
  await recordProviderUsage(embeddingModelId, usage.tokens);
  return validateEmbedding(embedding);
}

export async function embedResumeChunks(values: string[], abortSignal?: AbortSignal): Promise<number[][]> {
  if (values.length === 0) return [];

  const { embeddings, usage } = await embedMany({
    model: embeddingModel,
    values,
    abortSignal,
    providerOptions: options("RETRIEVAL_DOCUMENT"),
    maxRetries: 0,
  });
  await recordProviderUsage(embeddingModelId, usage.tokens);
  if (embeddings.length !== values.length) {
    throw new Error("Embedding provider returned an unexpected number of vectors");
  }
  return embeddings.map(validateEmbedding);
}
