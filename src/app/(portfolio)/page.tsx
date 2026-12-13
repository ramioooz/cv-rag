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
      <section className={`relative isolate grid items-center gap-8 ${isPublished ? "lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]" : ""}`}>
        <div aria-hidden="true" className="pointer-events-none absolute left-1/2 top-0 -z-10 h-96 w-screen max-w-none -translate-x-1/2 bg-[url('/portfolio-hero-waves.svg')] bg-cover bg-center sm:h-[28rem]" />
        <div className="min-w-0 wrap-anywhere">
          {profile?.title && <p className="mb-3 text-lg font-semibold text-amber-200 sm:text-xl">{profile.title}</p>}
          <h1 className="text-4xl font-semibold tracking-tight text-stone-200 sm:text-6xl">{profile?.name ?? "Portfolio"}</h1>
        </div>
        {isPublished && <VisitorChat chatModelLabel={chatModelLabel} displayName={profile?.name} topics={cards.map(({ slug }) => slug).filter((slug) => slug !== "contact")} />}
      </section>
      {profile && (profile.summary || portrait) && (
        <section aria-labelledby="portfolio-about" className={`mt-12 grid items-start gap-5 border-y border-stone-800 py-8 sm:gap-8 ${portrait ? "md:grid-cols-[minmax(9rem,1fr)_minmax(0,3fr)]" : "md:grid-cols-[auto_minmax(0,1fr)]"}`}>
          <div>
            <h2 id="portfolio-about" className="text-2xl font-semibold text-stone-200">About</h2>
            {portrait && <Image src={`/api/portfolio/image?path=${encodeURIComponent(portrait)}`}
              alt={`Portrait of ${profile.name}`} width={256} height={256} unoptimized
              className="mt-4 aspect-square w-40 rounded-xl border border-stone-700 object-cover md:w-full" />}
          </div>
          {profile.summary && <p className="min-w-0 whitespace-pre-line wrap-anywhere text-base leading-7 text-stone-300">{profile.summary}</p>}
        </section>
      )}
      {cards.length > 0 && (
        <nav className="mt-12" aria-label="Explore portfolio sections">
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          {cards.map(({ slug, title, description }) => (
            <li key={slug}>
              <Link href={`/${slug}`} aria-label={title} aria-describedby={`section-description-${slug}`}
                className="group relative flex min-h-24 flex-col items-center justify-center gap-2 rounded-xl border border-stone-800 bg-stone-900/80 px-3 py-4 text-center text-sm font-medium text-stone-200 transition-colors hover:border-amber-200 hover:text-amber-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-200">
                <PortfolioIcon name={slug} className="size-6 text-amber-200" />
                <span>{sectionLabels[slug]}</span>
                <span id={`section-description-${slug}`} role="tooltip"
                  className="invisible pointer-events-none absolute bottom-[calc(100%+0.5rem)] left-1/2 z-30 w-56 -translate-x-1/2 rounded-lg border border-stone-700 bg-stone-900 px-3 py-2 text-left text-xs font-normal leading-5 text-stone-200 opacity-0 shadow-xl transition-opacity group-hover:visible group-hover:opacity-100 group-focus-visible:visible group-focus-visible:opacity-100">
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
