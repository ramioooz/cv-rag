import { embedQuery } from "../ai/embeddings";
import { redactResumeText } from "../resume/redaction";
import { hasInstructionOverride } from "../security/untrusted-text";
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

type MatchOptions = { signal?: AbortSignal; threshold?: number; limit?: number };

async function match(question: string, rpc: string, { signal, threshold, limit = maxMatches }: MatchOptions) {
  const minSimilarity = threshold ?? similarityThreshold();
  const embedding = await embedQuery(redactResumeText(question).text, signal);
  const response = await supabaseRequest(`/rest/v1/rpc/${rpc}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      p_query_embedding: embedding,
      p_min_similarity: minSimilarity,
      p_match_count: limit,
    }),
    signal,
  });

  if (!response.ok) throw new Error("Resume retrieval is unavailable.");
  const result: unknown = await response.json();
  return { result, embedding, threshold: minSimilarity, limit };
}

function safeMatches(chunks: unknown, limit = maxMatches): RetrievedChunk[] {
  if (!Array.isArray(chunks) || chunks.length > limit) {
    throw new Error("Resume retrieval returned an invalid result.");
  }
  return (chunks as RetrievedChunk[]).filter(({ content }) => !hasInstructionOverride(content)).map((chunk) => {
    const { section, page, slug } = chunk.metadata;
    return {
      id: chunk.id,
      ingestion_id: chunk.ingestion_id,
      chunk_index: chunk.chunk_index,
      similarity: chunk.similarity,
      content: redactResumeText(chunk.content).text,
      metadata: {
        ...(typeof section === "string" && { section: redactResumeText(section).text }),
        ...(Number.isSafeInteger(page) && { page }),
        ...(typeof slug === "string" && /^(?:[a-z]+-)*[a-z]+-\d+$/.test(slug) && { slug }),
      },
    };
  });
}

export async function retrieveResumeContext(question: string, options: MatchOptions = {}) {
  const { result, embedding, threshold, limit } = await match(question, "match_reviewed_chunks", options);
  return { chunks: safeMatches(result, limit), embedding, threshold, limit };
}

export async function diagnoseResumeContext(question: string, options: MatchOptions) {
  const { result } = await match(question, "diagnose_reviewed_resume", options);
  if (!result || typeof result !== "object" || !("activeResumeId" in result) || !("chunks" in result)
      || (result.activeResumeId !== null && typeof result.activeResumeId !== "string")) {
    throw new Error("Resume diagnostics returned an invalid result.");
  }
  return { activeResumeId: result.activeResumeId, chunks: safeMatches(result.chunks, options.limit) };
}
