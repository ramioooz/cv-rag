import { readAnswerCacheEnabled } from "../../../lib/chat/answer-cache-settings";
import { randomUUID } from "node:crypto";
import { streamResumeAnswer } from "../../../lib/chat/answer";
import { ChatRequestError, parseChatRequest } from "../../../lib/chat/request";
import { retrieveResumeContext } from "../../../lib/chat/retrieval";
import { isCacheableQuestion, semanticAnswerCache } from "../../../lib/chat/semantic-cache";
import { enforceRateLimit } from "../../../lib/security/rate-limit";
import { recordUsageEvent, withPublicUsageContext } from "../../../lib/analytics/metering";

export const maxDuration = 30;

function reject(error: string, status: number, extraHeaders?: Record<string, string>) {
  return Response.json({ error }, { status, headers: { "Cache-Control": "no-store", ...extraHeaders } });
}

export async function POST(request: Request) {
  if (process.env.NODE_ENV === "production" && process.env.PUBLIC_CHAT_ENABLED !== "true") {
    return reject("Public chat is not available yet.", 503);
  }

  return withPublicUsageContext(request.headers, new URL(request.url).hostname, async () => {
    const requestId = randomUUID();
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(25_000)]);
    try {
      const { messages, question } = await parseChatRequest(request);
      const limited = await enforceRateLimit(request, "publicChat", signal);
      if (limited) {
        if (limited.status === 429) await recordUsageEvent({ eventType: "rate_limit", outcome: "denied" });
        return limited;
      }

      const history = messages.slice(0, -1);
      const cacheEnabled = isCacheableQuestion(question) && await readAnswerCacheEnabled().catch(() => false);
      const answerHistory = cacheEnabled ? [] : history;
      const context = await retrieveResumeContext(question, { signal, history: answerHistory });
      console.info(JSON.stringify({ event: "chat_diagnostic", requestId, stage: "retrieval", outcome: "completed", chunkCount: context.chunks.length, chunkIds: context.chunks.map(({ id }) => id) }));
      const cache = cacheEnabled ? semanticAnswerCache(question, context, signal) : undefined;
      return streamResumeAnswer(question, answerHistory, context.chunks, signal, cache, requestId);
    } catch (error) {
      console.error(JSON.stringify({ event: "chat_diagnostic", requestId, stage: "request", outcome: "failed" }));
      if (error instanceof ChatRequestError) return reject(error.message, error.status);
      return reject("Chat is temporarily unavailable. Try again.", 503);
    }
  });
}
