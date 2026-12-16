import { cache } from "react";
import { publicContactForProfile, readActivePortfolioProfile, type ActivePortfolioProfile, type PortfolioProfile } from "../../lib/portfolio/profile";

export const readPortfolio = cache(async (): Promise<ActivePortfolioProfile | null> => {
  try {
    const active = await readActivePortfolioProfile();
    if (active.status !== "published") return active;
    const profile = { ...active.profile, contact: publicContactForProfile(active.profile, active.contactVisible) };
    delete profile.publicContactFields;
    return { ...active, profile };
  } catch {
    return null;
  }
});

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
    slug: "education",
    title: "Education & credentials",
    description: "Education, training, and certificates.",
  },
  {
    slug: "skills",
    title: "Skills and Languages",
    description: "Tools, technologies, areas of expertise, and languages.",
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
    education: Boolean(profile.education?.length),
    skills: profile.skills.length > 0,
    contact: Boolean(profile.contact?.email || profile.contact?.phone || profile.contact?.location),
  };
  return sections.filter(({ slug }) => hasContent[slug]);
}
