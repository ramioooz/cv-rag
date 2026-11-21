import { cache } from "react";
import { type PortfolioProfile } from "../../lib/portfolio/profile";

import { readActivePortfolioRelease } from "../../lib/portfolio/release";

export const readPortfolioRelease = cache(() => readActivePortfolioRelease().catch(() => null));
export const readPortfolio = async () => (await readPortfolioRelease())?.state ?? null;

export const sections = [
  {
    slug: "experience",
    title: "Experience",
    description: "Professional roles and the work behind them.",
  },
  {
    slug: "projects",
    title: "Projects",
    description: "Selected projects and links to explore them.",
  },
  {
    slug: "skills",
    title: "Skills",
    description: "Tools, technologies, and areas of expertise.",
  },
  {
    slug: "contact",
    title: "Contact",
    description: "Public ways to get in touch.",
  },
] as const;

export function visibleSections(profile: PortfolioProfile | null | undefined) {
  if (!profile) return [];

  const hasContent: Record<(typeof sections)[number]["slug"], boolean> = {
    experience: profile.experience.length > 0,
    projects: profile.projects.length > 0,
    skills: profile.skills.length > 0,
    contact: Boolean(profile.contact?.email || profile.contact?.url),
  };
  return sections.filter(({ slug }) => hasContent[slug]);
}
