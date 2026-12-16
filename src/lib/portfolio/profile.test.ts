import { expect, it } from "vitest";
import { isPortfolioDraft, isPortfolioProfile, publicContactForProfile } from "./profile";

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

it("publishes only selected contact fields, with legacy visibility respected", () => {
  const profile = {
    name: "Example Person", experience: [], projects: [], skills: [],
    contact: { email: "owner@example.test", phone: "+1 202 555 0142", url: "https://example.test" },
  };
  expect(publicContactForProfile(profile)).toEqual({ email: "owner@example.test", phone: "+1 202 555 0142" });
  expect(publicContactForProfile(profile, false)).toEqual({});
  expect(publicContactForProfile({ ...profile, publicContactFields: ["email"] }, false)).toEqual({ email: "owner@example.test" });
  expect(publicContactForProfile({ ...profile, publicContactFields: [] })).toEqual({});
  expect(isPortfolioProfile({ ...profile, publicContactFields: ["location"] })).toBe(false);
  expect(isPortfolioProfile({ ...profile, publicContactFields: ["url"] })).toBe(false);
});
