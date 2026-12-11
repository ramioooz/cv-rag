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
  const chatConfiguration = portfolio?.status === "published"
    ? await getActiveChatConfiguration().catch(() => null) : null;
  const chatModelLabel = chatConfiguration
    ? chatModels[chatConfiguration.provider].find(({ id }) => id === chatConfiguration.model)?.label ?? chatConfiguration.model
    : undefined;
  return (
    <>
      <section className={`relative isolate ${profile?.portrait && portfolio?.portraitVisible === true ? "flex flex-col gap-7 sm:flex-row sm:items-center sm:gap-9" : "max-w-3xl"}`}>
        <div aria-hidden="true" className="pointer-events-none absolute left-1/2 top-1/2 -z-10 h-[calc(100%+10rem)] w-screen max-w-none -translate-x-1/2 -translate-y-1/2 bg-[url('/portfolio-hero-waves.svg')] bg-cover bg-center opacity-100" />
        {profile?.portrait && portfolio?.portraitVisible === true && <Image src={`/api/portfolio/image?path=${encodeURIComponent(profile.portrait)}`}
          alt={`Portrait of ${profile.name}`} width={256} height={256} unoptimized priority
          className="relative z-10 aspect-square w-56 shrink-0 rounded-xl border border-stone-700 object-cover sm:w-64" />}
        <div className="relative z-10 min-w-0">
          <h1 className="text-4xl font-semibold tracking-tight text-stone-200 sm:text-6xl">{profile?.name ?? "Portfolio"}</h1>
          {profile?.title && <p className="mt-3 text-xl text-amber-200 sm:text-2xl">{profile.title}</p>}
          {profile?.summary && <p className="mt-5 max-w-xl whitespace-pre-line text-base leading-7 text-stone-300">{profile.summary}</p>}
        </div>
      </section>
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
      ) : portfolio?.status === "published" ? (
        <VisitorChat chatModelLabel={chatModelLabel} displayName={profile?.name} topics={cards.map(({ slug }) => slug).filter((slug) => slug !== "contact")} />
      ) : null}
    </>
  );
}
