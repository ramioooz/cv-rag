export const sourceRepositoryUrl = "https://github.com/ramioooz/rag-portfolio-starter";

export async function readSourceRepositoryStarCount(): Promise<number | null> {
  try {
    const response = await fetch("https://api.github.com/repos/ramioooz/rag-portfolio-starter", {
      headers: {
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
      },
      next: { revalidate: 21_600 },
      signal: AbortSignal.timeout(4_000),
    });
    if (!response.ok) return null;
    const result: unknown = await response.json();
    if (!result || typeof result !== "object" || !("stargazers_count" in result)
      || typeof result.stargazers_count !== "number" || !Number.isSafeInteger(result.stargazers_count)
      || result.stargazers_count < 0) return null;
    return result.stargazers_count;
  } catch {
    return null;
  }
}

export function formatStarCount(count: number) {
  return new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(count);
}
