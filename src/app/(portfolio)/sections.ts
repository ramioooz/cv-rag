import { cache } from "react";
import { readActivePortfolioProfile } from "../../lib/portfolio/profile";

export const readPortfolio = cache(() => readActivePortfolioProfile().catch(() => null));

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
