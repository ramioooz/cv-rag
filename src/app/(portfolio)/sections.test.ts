import { expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { visibleSections } from "./sections";
import type { PortfolioProfile } from "../../lib/portfolio/profile";

it("shows Education & credentials only when the profile has education records", () => {
  const base: PortfolioProfile = { name: "Maya Reed", experience: [], projects: [], skills: [] };
  expect(visibleSections(base).some(({ slug }) => slug === "education")).toBe(false);
  expect(visibleSections({ ...base, education: [{ qualification: "BA Media Production" }] })
    .find(({ slug }) => slug === "education")).toMatchObject({ title: "Education & credentials" });
});

it("labels the skills section for both skills and languages", () => {
  const profile: PortfolioProfile = { name: "Maya Reed", experience: [], projects: [], skills: ["English - Fluent"] };
  expect(visibleSections(profile).find(({ slug }) => slug === "skills"))
    .toMatchObject({ title: "Skills and Languages" });
});
