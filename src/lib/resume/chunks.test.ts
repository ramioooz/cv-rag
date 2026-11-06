import { describe, expect, it } from "vitest";
import { chunkResumePages } from "./chunks";

describe("chunkResumePages", () => {
  it("keeps jobs separate and prefixes role, company and dates when delimited", () => {
    const chunks = chunkResumePages([
      "EXPERIENCE\nEngineer | Acme | 2020–2022\n• Built APIs\nAnalyst | Example | 2022–Present\n• Improved reporting",
      "SKILLS\nTypeScript, SQL",
    ]);

    expect(chunks).toHaveLength(3);
    expect(chunks[0]).toEqual({
      content: "EXPERIENCE\nEngineer | Acme | 2020–2022\n\n• Built APIs",
      metadata: { section: "EXPERIENCE", page: 1, slug: "experience-1" },
    });
    expect(chunks[1].content).toContain("Analyst | Example | 2022–Present");
    expect(chunks[2].metadata).toEqual({ section: "SKILLS", page: 2, slug: "skills-3" });
  });

  it("splits long entries with overlap and carries the heading forward", () => {
    const words = Array.from({ length: 550 }, (_, index) => `word${index}`);
    const chunks = chunkResumePages([`Projects\n${words.join(" ")}`]);

    expect(chunks).toHaveLength(2);
    expect(chunks.every(({ content }) => content.split(/\s+/).length <= 400)).toBe(true);
    expect(chunks[1].content.startsWith("Projects\n")).toBe(true);
    expect(chunks[1].content).toContain("word399");
    expect(chunks[1].content).toContain("word549");
  });

  it("uses the first source page for a chunk and preserves heading context across pages", () => {
    const chunks = chunkResumePages(["", "Skills\nJavaScript", "TypeScript"]);
    expect(chunks[0].metadata.page).toBe(2);
    expect(chunks[0].content).toContain("JavaScript\nTypeScript");
  });

  it("preserves short text without a heading", () => {
    expect(chunkResumePages(["Built APIs"])).toEqual([
      { content: "Built APIs", metadata: { page: 1, slug: "resume-1" } },
    ]);
  });

  it("rejects documents without usable text", () => {
    expect(() => chunkResumePages([" ", "Skills"])).toThrow("No resume text");
  });
});
