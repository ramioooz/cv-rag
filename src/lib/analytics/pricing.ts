export type PriceEstimate = { costUsd: number | null; priceVersion: string | null; sourceUrl: string | null };

type Price = {
  provider: string; model: string; effectiveFrom: string; version: string;
  inputPerMillionUsd: number; outputPerMillionUsd: number;
  sourceUrl: string;
  longPrompt?: { threshold: number; inputPerMillionUsd: number; outputPerMillionUsd: number };
};

const prices: Price[] = [
  { provider: "google", model: "gemini-3.1-flash-lite", effectiveFrom: "2026-12-05", version: "2026-12-05",
    inputPerMillionUsd: 0.25, outputPerMillionUsd: 1.50, sourceUrl: "https://ai.google.dev/gemini-api/docs/pricing" },
  { provider: "google", model: "gemini-embedding-001", effectiveFrom: "2026-12-05", version: "2026-12-05",
    inputPerMillionUsd: 0.15, outputPerMillionUsd: 0, sourceUrl: "https://ai.google.dev/gemini-api/docs/pricing" },
  { provider: "openai", model: "gpt-6-luna", effectiveFrom: "2026-12-05", version: "2026-12-05",
    inputPerMillionUsd: 0.10, outputPerMillionUsd: 0.50, sourceUrl: "https://developers.openai.com/api/docs/models/gpt-6-luna" },
  { provider: "openai", model: "text-embedding-3-small", effectiveFrom: "2026-12-05", version: "2026-12-05",
    inputPerMillionUsd: 0.02, outputPerMillionUsd: 0, sourceUrl: "https://developers.openai.com/api/docs/models/text-embedding-3-small" },
  { provider: "openai", model: "text-embedding-3-large", effectiveFrom: "2026-12-05", version: "2026-12-05",
    inputPerMillionUsd: 0.13, outputPerMillionUsd: 0, sourceUrl: "https://developers.openai.com/api/docs/models/text-embedding-3-large" },
  { provider: "voyage", model: "voyage-4-lite", effectiveFrom: "2026-12-09", version: "2026-12-09",
    inputPerMillionUsd: 0.02, outputPerMillionUsd: 0, sourceUrl: "https://www.mongodb.com/docs/voyageai/models/" },
  { provider: "anthropic", model: "claude-haiku-5-5", effectiveFrom: "2026-12-05", version: "2026-12-05",
    inputPerMillionUsd: 0.10, outputPerMillionUsd: 0.50, sourceUrl: "https://www.anthropic.com/claude-haiku-5-5",
    longPrompt: { threshold: 100_000, inputPerMillionUsd: 0.50, outputPerMillionUsd: 2.50 } },
];

export function estimateProviderCost(provider: string, model: string, inputTokens: number | null,
  outputTokens: number | null, occurredAt = new Date()): PriceEstimate {
  const price = prices.filter(item => item.provider === provider && item.model === model
    && item.effectiveFrom <= occurredAt.toISOString().slice(0, 10))
    .sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom))[0];
  if (!price) return { costUsd: null, priceVersion: null, sourceUrl: null };
  if (!Number.isSafeInteger(inputTokens) || inputTokens! < 0 || !Number.isSafeInteger(outputTokens) || outputTokens! < 0) {
    return { costUsd: null, priceVersion: price.version, sourceUrl: price.sourceUrl };
  }
  const rate = price.longPrompt && inputTokens! > price.longPrompt.threshold ? price.longPrompt : price;
  const costUsd = Math.round(((inputTokens! * rate.inputPerMillionUsd + outputTokens! * rate.outputPerMillionUsd) / 1_000_000) * 1e8) / 1e8;
  return { costUsd, priceVersion: price.version, sourceUrl: price.sourceUrl };
}
