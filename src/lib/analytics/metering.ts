import { AsyncLocalStorage } from "node:async_hooks";
import { verifiedVisitorId } from "./visitor";
import { estimateProviderCost } from "./pricing";
import { supabaseRequest } from "../supabase/server";

type Context = { source: "public"; visitorId: string | null };
type UsageEvent = {
  eventType: "chat_request" | "embedding_request" | "rate_limit";
  outcome: "success" | "failure" | "denied" | "cache_hit";
  provider?: string; model?: string;
  inputTokens?: number | null; outputTokens?: number | null;
};

const usageContext = new AsyncLocalStorage<Context>();

export function withPublicUsageContext<T>(cookieHeader: string | null, callback: () => T): T {
  const cookie = /(?:^|;\s*)portfolio_visitor=([^;]+)/.exec(cookieHeader ?? "")?.[1];
  let visitorId: string | null = null;
  try { visitorId = verifiedVisitorId(cookie); } catch { /* Invalid identity remains anonymous. */ }
  return usageContext.run({ source: "public", visitorId }, callback);
}

export async function recordUsageEvent(event: UsageEvent): Promise<void> {
  const context = usageContext.getStore();
  const occurredAt = new Date();
  const input = event.inputTokens ?? null;
  const output = event.outputTokens ?? null;
  const noDispatch = event.outcome === "cache_hit" || event.outcome === "denied";
  const price = event.outcome === "success" && event.provider && event.model
    ? estimateProviderCost(event.provider, event.model, input, output, occurredAt) : null;
  const estimatedCostUsd = noDispatch ? 0 : price?.costUsd ?? null;
  const priceVersion = noDispatch ? "no-dispatch-v1" : price?.priceVersion ?? null;
  try {
    await supabaseRequest("/rest/v1/portfolio_analytics_events", {
      method: "POST",
      headers: { "Content-Type": "application/json", Prefer: "return=minimal" },
      body: JSON.stringify({
        occurred_at: occurredAt.toISOString(), source: context?.source ?? "admin",
        visitor_id: context?.visitorId ?? null, event_type: event.eventType,
        provider: event.provider ?? null, model: event.model ?? null, outcome: event.outcome,
        input_tokens: input, output_tokens: output,
        price_version: priceVersion, estimated_cost_usd: estimatedCostUsd,
      }),
      signal: AbortSignal.timeout(1000),
    });
  } catch { /* Metering does not change the provider response. */ }
}
