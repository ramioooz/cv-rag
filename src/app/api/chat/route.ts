import { streamResumeAnswer } from "../../../lib/chat/answer";
import { chatClientId } from "../../../lib/chat/client-id";
import { ChatRequestError, parseChatRequest } from "../../../lib/chat/request";
import { retrieveResumeContext } from "../../../lib/chat/retrieval";
import { semanticAnswerCache } from "../../../lib/chat/semantic-cache";
import { supabaseRequest } from "../../../lib/supabase/server";

export const maxDuration = 30;

function reject(error: string, status: number, extraHeaders?: Record<string, string>) {
  return Response.json({ error }, { status, headers: { "Cache-Control": "no-store", ...extraHeaders } });
}

export async function POST(request: Request) {
  if (process.env.NODE_ENV === "production" && process.env.PUBLIC_CHAT_ENABLED !== "true") {
    return reject("Public chat is not available yet.", 503);
  }

  const signal = AbortSignal.any([request.signal, AbortSignal.timeout(25_000)]);
  try {
    const { messages, question } = await parseChatRequest(request);
    const admission = await supabaseRequest("/rest/v1/rpc/check_rate_limit", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        p_ip_hash: chatClientId(request.headers),
        p_max: 10,
        p_window: "1 minute",
      }),
      signal: AbortSignal.any([signal, AbortSignal.timeout(5_000)]),
    });
    if (!admission.ok) return reject("Chat is temporarily unavailable. Try again.", 503);
    const allowed: unknown = await admission.json();
    if (allowed === false) return reject("Too many requests. Try again in a minute.", 429, { "Retry-After": "60" });
    if (allowed !== true) return reject("Chat is temporarily unavailable. Try again.", 503);

    const context = await retrieveResumeContext(question, { signal });
    const history = messages.slice(0, -1);
    const cache = semanticAnswerCache(question, history.length, context, signal);
    return streamResumeAnswer(question, history, context.chunks, signal, cache);
  } catch (error) {
    if (error instanceof ChatRequestError) return reject(error.message, error.status);
    return reject("Chat is temporarily unavailable. Try again.", 503);
  }
}
