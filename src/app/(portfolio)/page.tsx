import Link from "next/link";
import { getActiveChatConfiguration } from "../../lib/ai/provider-settings";
import { chatModels } from "../../lib/ai/provider-registry";
import Image from "next/image";
import { PortfolioIcon } from "./icons";
import VisitorChat from "./visitor-chat";
import { readPortfolio, sections, visibleSections } from "./sections";

export const dynamic = "force-dynamic";

const sectionLabels: Record<(typeof sections)[number]["slug"], string> = {
  experience: "Experience",
  projects: "Projects",
  education: "Education",
  skills: "Skills",
  contact: "Contact",
};

export async function generateMetadata() {
  const profile = (await readPortfolio())?.profile;
  return {
    title: profile?.name ?? "Portfolio",
    description: profile?.summary ?? "Professional experience, projects, and skills.",
  };
}

export default async function Home() {
  const portfolio = await readPortfolio();
  const profile = portfolio?.profile ?? null;
  const cards = visibleSections(profile);
  const isPublished = portfolio?.status === "published";
  const portrait = isPublished && portfolio.portraitVisible === true ? portfolio.profile.portrait : undefined;
  const chatConfiguration = isPublished
    ? await getActiveChatConfiguration().catch(() => null) : null;
  const chatModelLabel = chatConfiguration
    ? chatModels[chatConfiguration.provider].find(({ id }) => id === chatConfiguration.model)?.label ?? chatConfiguration.model
    : undefined;
  return (
    <>
      <section id="portfolio-hero" className={`relative isolate grid items-center gap-[clamp(2rem,6vw,6rem)] py-[clamp(2.5rem,7vw,6rem)] max-[700px]:gap-[1.65rem] max-[700px]:pt-[1.65rem] max-[700px]:pb-8 ${isPublished ? "min-[701px]:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]" : ""}`}>
        <div aria-hidden="true" className="pointer-events-none absolute left-1/2 top-0 -z-10 h-96 opacity-65 motion-reduce:hidden w-screen max-w-none -translate-x-1/2 bg-[url('/portfolio-hero-waves.svg')] bg-cover bg-center sm:h-[28rem]" />
        <div className={`min-w-0 wrap-anywhere ${isPublished ? "min-[701px]:flex min-[701px]:min-h-[22rem] min-[701px]:flex-col min-[701px]:justify-center min-[701px]:self-start" : ""}`}>
          {profile?.title && <p className="mb-3 font-heading text-[clamp(1rem,2vw,1.125rem)] font-semibold tracking-[.08em] text-[#ffdc91] uppercase">{profile.title}</p>}
          <h1 className="text-[clamp(2.5rem,6vw,4.5rem)] leading-[.94] font-medium tracking-[-.06em] max-[700px]:leading-[.98]">{profile?.name ?? "Portfolio"}</h1>
        </div>
        {isPublished && <VisitorChat chatModelLabel={chatModelLabel} displayName={profile?.name} topics={cards.map(({ slug }) => slug).filter((slug) => slug !== "contact")} />}
      </section>
      {profile && (profile.summary || portrait) && (
        <section aria-labelledby="portfolio-about" className={`grid items-start gap-x-8 gap-y-4 border-y border-[#443931] py-8 ${portrait ? "md:grid-cols-[minmax(9rem,1fr)_minmax(0,3fr)]" : "md:grid-cols-[auto_minmax(0,1fr)]"}`}>
          <h2 id="portfolio-about" className={`text-[1.5rem] font-bold ${portrait ? "md:col-span-2" : ""}`}>About</h2>
          {portrait && <Image src={`/api/portfolio/image?path=${encodeURIComponent(portrait)}`}
            alt={`Portrait of ${profile.name}`} width={256} height={256} unoptimized
            className="aspect-square w-40 rounded-xl border border-stone-700 object-cover md:w-full" />}
          {profile.summary && <div className="min-w-0 space-y-4 text-[#b9afa4]">
            {profile.summary.trim().split(/\n\s*\n/).map((paragraph, index) => (
              <p key={index} className="whitespace-pre-line wrap-anywhere">{paragraph}</p>
            ))}
          </div>}
        </section>
      )}
      {cards.length > 0 && (
        <nav className="mt-8" aria-labelledby="explore-my-work">
          <h2 id="explore-my-work" className="mb-4 text-[1.5rem] font-bold">Explore my work</h2>
          <ul className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,12rem),1fr))] gap-3">
          {cards.map(({ slug, title, description }) => (
            <li key={slug}>
              <Link href={`/${slug}`} aria-label={title} aria-describedby={`section-description-${slug}`}
                className="flex h-full min-h-32 flex-col gap-1.5 rounded-xl border border-[#443931] bg-[#1b1714] p-4 transition-colors hover:border-[#ffdc91] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-200">
                <span className="flex items-center gap-2 font-heading font-bold">
                  <PortfolioIcon name={slug} className="size-[1.1rem] shrink-0 text-[#ffdc91]" />
                  {sectionLabels[slug]}
                </span>
                <span id={`section-description-${slug}`} className="text-[.875rem] text-[#b9afa4]">
                  {description}
                </span>
              </Link>
            </li>
            ))}
          </ul>
        </nav>
      )}
      {portfolio?.status === "no_resume" ? (
        <p role="status" className="mt-12 text-stone-300">
          No résumé published yet. <Link href="/admin" className="text-amber-200 underline underline-offset-4">Open administration</Link>
        </p>
      ) : portfolio?.status === "profile_pending" ? (
        <p role="status" className="mt-12 text-stone-300">
          The portfolio profile is awaiting approval. <Link href="/admin" className="text-amber-200 underline underline-offset-4">Open administration</Link>
        </p>
      ) : null}
    </>
  );
}
