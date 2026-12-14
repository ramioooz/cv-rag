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
      <section className={`relative isolate grid items-center gap-8 sm:gap-12 ${isPublished ? "lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]" : ""}`}>
        <div aria-hidden="true" className="pointer-events-none absolute left-1/2 top-0 -z-10 h-96 opacity-65 motion-reduce:hidden w-screen max-w-none -translate-x-1/2 bg-[url('/portfolio-hero-waves.svg')] bg-cover bg-center sm:h-[28rem]" />
        <div className="min-w-0 wrap-anywhere">
          {profile?.title && <p className="mb-3 font-heading text-base font-semibold tracking-[.08em] text-[#ffdc91] uppercase sm:text-xl">{profile.title}</p>}
          <h1 className="text-[clamp(2.75rem,7.4vw,6rem)] leading-[.96] font-medium tracking-[-.06em]">{profile?.name ?? "Portfolio"}</h1>
        </div>
        {isPublished && <VisitorChat chatModelLabel={chatModelLabel} displayName={profile?.name} topics={cards.map(({ slug }) => slug).filter((slug) => slug !== "contact")} />}
      </section>
      {profile && (profile.summary || portrait) && (
        <section aria-labelledby="portfolio-about" className={`mt-12 grid items-start gap-5 border-y border-[#443931] py-8 sm:gap-8 ${portrait ? "md:grid-cols-[minmax(9rem,1fr)_minmax(0,3fr)]" : "md:grid-cols-[auto_minmax(0,1fr)]"}`}>
          <div>
            <h2 id="portfolio-about" className="text-2xl font-semibold text-stone-200">About</h2>
            {portrait && <Image src={`/api/portfolio/image?path=${encodeURIComponent(portrait)}`}
              alt={`Portrait of ${profile.name}`} width={256} height={256} unoptimized
              className="mt-4 aspect-square w-40 rounded-xl border border-stone-700 object-cover md:w-full" />}
          </div>
          {profile.summary && <p className="min-w-0 whitespace-pre-line wrap-anywhere text-base leading-relaxed text-[#b9afa4]">{profile.summary}</p>}
        </section>
      )}
      {cards.length > 0 && (
        <nav className="mt-8" aria-labelledby="explore-my-work">
          <h2 id="explore-my-work" className="mb-4 text-2xl font-semibold">Explore my work</h2>
          <ul className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,12rem),1fr))] gap-3">
          {cards.map(({ slug, title, description }) => (
            <li key={slug}>
              <Link href={`/${slug}`} aria-label={title} aria-describedby={`section-description-${slug}`}
                className="flex h-full min-h-28 flex-col gap-2 rounded-xl border border-[#443931] bg-[#1b1714] p-4 transition-colors hover:border-[#ffdc91] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-200">
                <span className="flex items-center gap-2 font-heading font-semibold">
                  <PortfolioIcon name={slug} className="size-5 shrink-0 text-[#ffdc91]" />
                  {sectionLabels[slug]}
                </span>
                <span id={`section-description-${slug}`} className="text-sm leading-relaxed text-[#b9afa4]">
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
