import { expect, it } from "vitest";
import { isPortfolioDraft, isPortfolioProfile } from "./profile";

const education = [{ qualification: "BA Media Production", institution: "Aster Arts College", period: "2017 - 2020" }];

it("accepts education records in portfolio drafts and published profiles", () => {
  const draft = { experience: [], projects: [], skills: [], education };
  expect(isPortfolioDraft(draft)).toBe(true);
  expect(isPortfolioProfile({ name: "Maya Reed", ...draft })).toBe(true);
});

it("rejects education records containing unsupported or private data", () => {
  expect(isPortfolioDraft({
    experience: [], projects: [], skills: [],
    education: [{ qualification: "BA Media Production", institution: "maya.reed@example.com" }],
  })).toBe(false);
  expect(isPortfolioDraft({ experience: [], projects: [], skills: [], education: [{ degree: "BA" }] })).toBe(false);
});
