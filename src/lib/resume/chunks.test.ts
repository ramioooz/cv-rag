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

  it("keeps separate title and date lines with the right responsibilities", () => {
    const chunks = chunkResumePages(["W O R K E X P E R I E N C E\nAnalyst | Example Group\nJuly 2024 - Present\n- Maintains forecasts.\nAssociate | Earlier Services\nJuly 2022 - June 2024\n- Reconciles accounts.\nC L I N I C A L  S K I L L S\nAssessment and handover"]);
    expect(chunks[0].content).toContain("Analyst | Example Group\nJuly 2024 - Present");
    expect(chunks[0].content).toContain("Maintains forecasts");
    expect(chunks[0].content).not.toContain("Earlier Services");
    expect(chunks[1].content).toContain("Associate | Earlier Services\nJuly 2022 - June 2024");
    expect(chunks[1].content).not.toContain("Maintains forecasts");
    expect(chunks[2].metadata.section).toBe("CLINICAL SKILLS");
  });

  it("keeps project and degree identifiers with the following dated entry", () => {
    const chunks = chunkResumePages(["PROJECTS\nTelemetry Service (Independent Project)\nEngineer | 2024 - Present\n• Built sensors.\nEDUCATION\nBA Media Production\nExample Arts College\n2017 - 2020"]);
    expect(chunks).toHaveLength(2);
    expect(chunks[0].content).toContain("Telemetry Service (Independent Project)\nEngineer | 2024 - Present");
    expect(chunks[1].content).toContain("BA Media Production\nExample Arts College\n2017 - 2020");
  });

  it("keeps separate role and plain employer names with their dated duties", () => {
    const chunks = chunkResumePages(["EXPERIENCE\nSoftware Engineer\nAcme Inc.\nJan 2020 - Present\n• Built APIs.\nSoftware Developer\nMaple Works\n2018 - 2020\n• Built reports."]);
    expect(chunks).toHaveLength(2);
    expect(chunks[0].content).toContain("Software Engineer\nAcme Inc.\nJan 2020 - Present");
    expect(chunks[0].content).not.toContain("Maple Works");
    expect(chunks[1].content).toContain("Software Developer\nMaple Works\n2018 - 2020");
  });
});
