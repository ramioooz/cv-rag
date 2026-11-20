import type { RetrievedChunk } from "./retrieval";
import { searchTerms, type SearchQuery } from "./query";

const fold = (value: string) => value.length > 4 && value.endsWith("s") ? value.slice(0, -1) : value;
export function rankEvidence(candidates: RetrievedChunk[], query: SearchQuery, limit = 5): RetrievedChunk[] {
  const ranked = candidates.map(chunk => {
    const terms = new Set(searchTerms(chunk.content, 2048).map(fold));
    const current = query.currentTerms.filter(term => terms.has(fold(term))).length;
    const history = query.historyTerms.filter(term => terms.has(fold(term))).length;
    const heading = searchTerms(String(chunk.metadata.section ?? "")).filter(term => query.currentTerms.some(value => fold(value) === fold(term))).length;
    const positions = query.currentTerms.map(term => chunk.content.toLowerCase().indexOf(term)).filter(index => index >= 0);
    const proximity = positions.length > 1 ? 1 / (1 + (Math.max(...positions) - Math.min(...positions)) / 100) : 0;
    const score = (chunk.fusion_score ?? 0) * 60 + current * 3 + history * 0.7 + heading + proximity + chunk.similarity;
    return { ...chunk, ranking: { score, currentMatches: current, historyMatches: history, headingMatches: heading, proximity } };
  }).filter(chunk => chunk.lexical_rank != null || chunk.ranking.currentMatches > 0 || chunk.ranking.historyMatches > 0 || chunk.similarity >= 0.65)
    .sort((a, b) => b.ranking.score - a.ranking.score || a.chunk_index - b.chunk_index || a.id.localeCompare(b.id));
  const selected: RetrievedChunk[] = [];
  const seen = new Set<string>();
  let bytes = 0;
  for (const chunk of ranked) {
    const identity = chunk.content.normalize("NFKC").replace(/\s+/gu, " ").trim().toLowerCase();
    const size = new TextEncoder().encode(chunk.content).length;
    if (seen.has(identity) || bytes + size > 16_000) continue;
    seen.add(identity); selected.push(chunk); bytes += size;
    if (selected.length >= Math.min(5, limit)) break;
  }
  return selected;
}
