import { createHash } from "node:crypto";
import { getActiveChatConfiguration } from "../ai/provider-settings";
import { supabaseRequest } from "../supabase/server";
import { answerInstructions, isSafeResumeAnswer } from "./answer";
import type { retrieveResumeContext } from "./retrieval";
import { parseCachedResponse, type ResumeResponse } from "./response";

// Bump this revision when redaction, security, or prompt construction changes.
const cachePolicyRevision = 2;
const intents = [
  ["skills", /^(what are your skills|can you summarize your skills|what skills do you have)$/],
  ["projects", /^(what are your projects|can you summarize your projects|what projects have you worked on)$/],
  ["education", /^(what is your education|can you summarize your education|what is your educational background)$/],
  ["certifications", /^(what are your certifications|can you summarize your certifications|what certifications do you have)$/],
] as const;

export function isCacheableQuestion(question: string): boolean {
  const normalized = question.trim().toLowerCase().replace(/\?$/, "");
  return intents.some(([, pattern]) => pattern.test(normalized));
}

type Context = Awaited<ReturnType<typeof retrieveResumeContext>>;
export type SemanticAnswerCache = {
  lookup: () => Promise<ResumeResponse | null>;
  store: (answer: ResumeResponse) => Promise<void>;
};

export function semanticAnswerCache(
  question: string, context: Context, signal: AbortSignal,
): SemanticAnswerCache | undefined {
  const normalized = question.trim().toLowerCase().replace(/\?$/, "");
  const intent = intents.find(([, pattern]) => pattern.test(normalized))?.[0];
  const resumeId = context.chunks[0]?.ingestion_id;
  if (!intent || !resumeId || context.chunks.some((chunk) => chunk.ingestion_id !== resumeId)) return;

  const floor = Number(process.env.SEMANTIC_CACHE_MIN_SIMILARITY?.trim() || "0.95");
  const capacity = Number(process.env.SEMANTIC_CACHE_CAPACITY?.trim() || "1000");
  if (!Number.isFinite(floor) || floor < 0 || floor > 1
      || !Number.isSafeInteger(capacity) || capacity < 1 || capacity > 2_147_483_647) return;

  const policyKey = getActiveChatConfiguration().then(({ provider, model }) => createHash("sha256").update(JSON.stringify([
    cachePolicyRevision, provider, model, context.embeddingConfiguration, answerInstructions,
    context.threshold, context.limit, floor, intents.map(([name, pattern]) => [name, pattern.source]),
  ])).digest("hex")).catch(() => null);
  const scope = {
    p_intent: intent,
    p_resume_id: resumeId,
    p_evidence_ids: context.chunks.map(({ id }) => id),
  };
  const candidateScope = { ...scope, p_query_embedding: context.embedding };

  async function rpc(name: string, body: object): Promise<unknown> {
    try {
      const response = await supabaseRequest(`/rest/v1/rpc/${name}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: AbortSignal.any([signal, AbortSignal.timeout(1000)]),
      });
      return response.ok ? await response.json() : null;
    } catch {
      return null;
    }
  }

  return {
    async lookup() {
      const resolvedPolicyKey = await policyKey;
      if (!resolvedPolicyKey) return null;
      const matches = await rpc("lookup_semantic_answer", { ...candidateScope, p_policy_key: resolvedPolicyKey, p_min_similarity: floor });
      if (!Array.isArray(matches) || matches.length !== 1) return null;
      const candidate = matches[0];
      if (!candidate || typeof candidate.id !== "string" || typeof candidate.answer !== "string") return null;
      const response = parseCachedResponse(candidate.answer, context.chunks);
      if (!response || !isSafeResumeAnswer(response.answer)) return null;
      const current = await rpc("touch_semantic_answer", { ...scope, p_policy_key: resolvedPolicyKey, p_id: candidate.id });
      return current === true ? response : null;
    },
    async store(answer) {
      const resolvedPolicyKey = await policyKey;
      if (!resolvedPolicyKey) return;
      const serialized = JSON.stringify(answer);
      if (serialized.length > 8192) return;
      await rpc("store_semantic_answer", { ...candidateScope, p_policy_key: resolvedPolicyKey, p_answer: serialized, p_capacity: capacity });
    },
  };
}
