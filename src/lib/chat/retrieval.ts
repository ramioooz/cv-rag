import { embedQuery } from "../ai/embeddings";
import { getActiveEmbeddingConfiguration, getPreparedEmbeddingConfiguration } from "../ai/provider-settings";
import { redactResumeText } from "../resume/redaction";
import { hasInstructionOverride } from "../security/untrusted-text";
import { supabaseRequest } from "../supabase/server";
import { buildSearchQuery, type ChatHistory } from "./query";
import { rankEvidence } from "./rerank";

export type RetrievedChunk = {
  id: string; ingestion_id: string; chunk_index: number; content: string;
  metadata: Record<string, unknown>; similarity: number;
  vector_rank?: number | null; lexical_rank?: number | null; fusion_score?: number;
  ranking?: { score: number; currentMatches: number; historyMatches: number; headingMatches: number; proximity: number };
};
type MatchOptions = { signal?: AbortSignal; threshold?: number; limit?: number; history?: ChatHistory };
const invalid = () => new Error("Resume retrieval returned an invalid result.");
function safeMatches(input: unknown, resumeId: string | null): RetrievedChunk[] {
  if (!Array.isArray(input) || input.length > 20) throw invalid();
  const result: RetrievedChunk[] = [];
  const seen = new Set<string>();
  for (const item of input) {
    if (!item || typeof item !== "object" || typeof item.id !== "string" || !item.id || seen.has(item.id)
      || item.ingestion_id !== resumeId || typeof resumeId !== "string" || !Number.isSafeInteger(item.chunk_index) || item.chunk_index < 0
      || typeof item.content !== "string" || item.content.length > 40_000
      || !Number.isFinite(item.similarity) || item.similarity < -1 || item.similarity > 1
      || !item.metadata || typeof item.metadata !== "object" || Array.isArray(item.metadata)) throw invalid();
    for (const key of ["vector_rank", "lexical_rank"]) {
      if (item[key] != null && (!Number.isSafeInteger(item[key]) || item[key] < 1 || item[key] > 20)) throw invalid();
    }
    if (item.fusion_score !== undefined && (!Number.isFinite(item.fusion_score) || item.fusion_score < 0 || item.fusion_score > 1)) throw invalid();
    seen.add(item.id);
    if (hasInstructionOverride(item.content)) continue;
    const { section, page, slug } = item.metadata;
    result.push({ id: item.id, ingestion_id: resumeId, chunk_index: item.chunk_index,
      similarity: item.similarity, content: redactResumeText(item.content).text,
      vector_rank: item.vector_rank ?? null, lexical_rank: item.lexical_rank ?? null, fusion_score: item.fusion_score ?? 0,
      metadata: {
        ...(typeof section === "string" && !hasInstructionOverride(section) && { section: redactResumeText(section).text }),
        ...(Number.isSafeInteger(page) && page > 0 && { page }),
        ...(typeof slug === "string" && /^(?:[a-z]+-)*[a-z]+-\d+$/.test(slug) && { slug }),
      },
    });
  }
  return result;
}

export async function retrieveResumeContext(question: string, options: MatchOptions = {}) {
  const threshold = options.threshold ?? Number(process.env.RESUME_MIN_SIMILARITY?.trim() || "0");
  const limit = options.limit ?? 5;
  if (!Number.isFinite(threshold) || threshold < 0 || threshold > 1 || !Number.isSafeInteger(limit) || limit < 1 || limit > 5) {
    throw new Error("Use a vector threshold from 0 to 1 and a limit from 1 to 5.");
  }
  const search = buildSearchQuery(question, options.history);
  const configuration = await getActiveEmbeddingConfiguration();
  const embedding = await embedQuery(search.embeddingText, options.signal, configuration);
  const response = await supabaseRequest("/rest/v1/rpc/retrieve_hybrid_resume", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ p_query_embedding: embedding, p_query_text: search.lexicalText, p_vector_floor: threshold, p_candidate_count: 20 }),
    signal: options.signal,
  });
  if (!response.ok) throw new Error("Resume retrieval is unavailable.");
  const body: unknown = await response.json();
  if (!body || typeof body !== "object" || !("activeResumeId" in body) || !("chunks" in body)
      || (body.activeResumeId !== null && typeof body.activeResumeId !== "string")) throw invalid();
  const candidates = safeMatches(body.chunks, body.activeResumeId);
  return { activeResumeId: body.activeResumeId, chunks: rankEvidence(candidates, search, limit), embedding, embeddingConfiguration: configuration, threshold, limit, search };
}

export async function retrievePreparedResumeContext(ingestionId: string, question: string, options: MatchOptions = {}) {
  const threshold = options.threshold ?? Number(process.env.RESUME_MIN_SIMILARITY?.trim() || "0");
  const limit = options.limit ?? 5;
  if (!/^[0-9a-f-]{36}$/i.test(ingestionId) || !Number.isFinite(threshold) || threshold < 0 || threshold > 1
      || !Number.isSafeInteger(limit) || limit < 1 || limit > 5) {
    throw new Error("Use a valid prepared résumé, vector threshold from 0 to 1, and a limit from 1 to 5.");
  }
  const search = buildSearchQuery(question, options.history);
  const configuration = await getPreparedEmbeddingConfiguration(ingestionId);
  const embedding = await embedQuery(search.embeddingText, options.signal, configuration);
  const response = await supabaseRequest("/rest/v1/rpc/retrieve_prepared_resume_hybrid", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ p_ingestion_id: ingestionId, p_query_embedding: embedding, p_query_text: search.lexicalText,
      p_vector_floor: threshold, p_candidate_count: 20 }),
    signal: options.signal,
  });
  if (!response.ok) throw new Error("Prepared résumé retrieval is unavailable.");
  const body: unknown = await response.json();
  if (!body || typeof body !== "object" || !("ingestionId" in body) || body.ingestionId !== ingestionId || !("chunks" in body)) throw invalid();
  const candidates = safeMatches(body.chunks, ingestionId);
  return { activeResumeId: ingestionId, chunks: rankEvidence(candidates, search, limit), embedding, embeddingConfiguration: configuration, threshold, limit, search };
}

export async function diagnoseResumeContext(question: string, options: MatchOptions = {}) {
  return retrieveResumeContext(question, options);
}
