import { expect, it } from "vitest";
import { estimateProviderCost } from "./pricing";

const date = new Date("2026-12-05T18:00:00Z");

it("estimates paid-standard usage using the price effective when the request occurred", () => {
  expect(estimateProviderCost("google", "gemini-3.1-flash-lite", 1_000_000, 1_000_000, date))
    .toMatchObject({ costUsd: 1.75, priceVersion: "2026-12-05" });
  expect(estimateProviderCost("google", "gemini-embedding-001", 1_000_000, 0, date).costUsd).toBe(0.15);
  expect(estimateProviderCost("openai", "text-embedding-3-small", 1_000_000, 0, date).costUsd).toBe(0.02);
  expect(estimateProviderCost("openai", "text-embedding-3-large", 1_000_000, 0, date).costUsd).toBe(0.13);
  expect(estimateProviderCost("voyage", "voyage-4-lite", 1_000_000, 0, new Date("2026-12-10T00:00:00Z")).costUsd).toBe(0.02);
});

it("keeps missing usage and unpriced models unknown", () => {
  expect(estimateProviderCost("google", "gemini-3.1-flash-lite", null, 5, date).costUsd).toBeNull();
  expect(estimateProviderCost("google", "other-model", 10, 5, date).costUsd).toBeNull();
  expect(estimateProviderCost("google", "gemini-3.1-flash-lite", 10, 5, new Date("2025-01-01")).costUsd).toBeNull();
});

it("uses the higher prompt tier for long prompts", () => {
  const cost = estimateProviderCost("anthropic", "claude-haiku-5-5", 200_000, 100_000, date);
  expect(cost.costUsd).toBe(0.35);
});
