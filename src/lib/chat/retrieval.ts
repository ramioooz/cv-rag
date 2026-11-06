import { embedQuery } from "../ai/embeddings";
import { supabaseRequest } from "../supabase/server";

export type RetrievedChunk = {
  id: string;
  ingestion_id: string;
  chunk_index: number;
  content: string;
  metadata: Record<string, unknown>;
  similarity: number;
};

const defaultSimilarity = 0.65;
const maxMatches = 5;

function similarityThreshold() {
  const configured = process.env.RESUME_MIN_SIMILARITY?.trim();
  const threshold = configured ? Number(configured) : defaultSimilarity;
  if (!Number.isFinite(threshold) || threshold < 0 || threshold > 1) {
    throw new Error("RESUME_MIN_SIMILARITY must be between 0 and 1.");
  }
  return threshold;
}

export async function retrieveResumeContext(
  question: string,
  { signal }: { signal?: AbortSignal } = {},
): Promise<RetrievedChunk[]> {
  const minSimilarity = similarityThreshold();
  const embedding = await embedQuery(question, signal);
  const response = await supabaseRequest("/rest/v1/rpc/match_chunks", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      p_query_embedding: embedding,
      p_min_similarity: minSimilarity,
      p_match_count: maxMatches,
    }),
    signal,
  });

  if (!response.ok) throw new Error("Resume retrieval is unavailable.");
  const chunks: unknown = await response.json();
  if (!Array.isArray(chunks) || chunks.length > maxMatches) {
    throw new Error("Resume retrieval returned an invalid result.");
  }
  return chunks;
}
