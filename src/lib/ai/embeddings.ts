import { google, type GoogleEmbeddingModelOptions } from "@ai-sdk/google";
import { embed, embedMany } from "ai";

export const embeddingDimensions = 768;
export const embeddingModelId = "gemini-embedding-001";
const embeddingModel = google.embedding(embeddingModelId);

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
  const { embedding } = await embed({
    model: embeddingModel,
    value,
    abortSignal,
    providerOptions: options("RETRIEVAL_QUERY"),
  });
  return validateEmbedding(embedding);
}

export async function embedResumeChunks(values: string[], abortSignal?: AbortSignal): Promise<number[][]> {
  if (values.length === 0) return [];

  const { embeddings } = await embedMany({
    model: embeddingModel,
    values,
    abortSignal,
    providerOptions: options("RETRIEVAL_DOCUMENT"),
  });
  if (embeddings.length !== values.length) {
    throw new Error("Embedding provider returned an unexpected number of vectors");
  }
  return embeddings.map(validateEmbedding);
}
