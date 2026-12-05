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
