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
const durationQuery = "How many years of professional experience does the resume state?";
const person = "[\\p{L}\\p{M}][\\p{L}\\p{M}'’\\-]*(?: [\\p{L}\\p{M}][\\p{L}\\p{M}'’\\-]*){0,3}";
const experience = "(?:(?:overall|total|professional|work|industry) )?experience";
const duration = "(?:(?:(?:less|more|fewer) than|at least|at most|over|under|exactly|about) )?(?:\\d+(?:\\.\\d+)?\\+?|[a-z]+(?:-[a-z]+)?) years?(?: of)?";
const overallDurationQuestions = [
  `^(?:does|do) ${person} have ${duration} ${experience}$`,
  `^(?:has|have) ${person} (?:got )?${duration} ${experience}$`,
  `^how many years?(?: of)? ${experience}(?: (?:does|do) ${person} have)?$`,
].map((pattern) => new RegExp(pattern, "iu"));

function isOverallDurationQuestion(question: string) {
  const normalized = question.normalize("NFKC").replace(/\s+/g, " ").trim().replace(/[?!.]+$/, "").trim();
  return overallDurationQuestions.some((pattern) => pattern.test(normalized));
}

function isEmptyMatch(result: unknown, rpc: string) {
  if (rpc === "match_reviewed_chunks") return Array.isArray(result) && result.length === 0;
  return result !== null && typeof result === "object" && "activeResumeId" in result && "chunks" in result
    && (result.activeResumeId === null || typeof result.activeResumeId === "string")
    && Array.isArray(result.chunks) && result.chunks.length === 0;
}

function similarityThreshold() {
  const configured = process.env.RESUME_MIN_SIMILARITY?.trim();
  const threshold = configured ? Number(configured) : defaultSimilarity;
  if (!Number.isFinite(threshold) || threshold < 0 || threshold > 1) {
    throw new Error("RESUME_MIN_SIMILARITY must be between 0 and 1.");
  }
  return threshold;
}

type MatchOptions = { signal?: AbortSignal; threshold?: number; limit?: number };

async function match(question: string, rpc: string, { signal, threshold, limit = maxMatches }: MatchOptions): Promise<{
  result: unknown; embedding: number[]; threshold: number; limit: number;
}> {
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
  if (question !== durationQuery && isEmptyMatch(result, rpc) && isOverallDurationQuestion(question)) {
    return match(durationQuery, rpc, { signal, threshold: minSimilarity, limit });
  }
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
