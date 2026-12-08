import Link from "next/link";
import Image from "next/image";
import type { ReactNode } from "react";
import VisitorChat from "./visitor-chat";
import { readPortfolio, sections, visibleSections } from "./sections";

export const dynamic = "force-dynamic";

const sectionIcons: Record<(typeof sections)[number]["slug"], ReactNode> = {
  experience: <><rect x="3" y="7" width="18" height="14" rx="2" /><path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M3 12h18M10 12v2h4v-2" /></>,
  projects: <><path d="m12 3 9 5-9 5-9-5 9-5Z" /><path d="m3 12 9 5 9-5M3 16l9 5 9-5" /></>,
  education: <><path d="m2 9 10-5 10 5-10 5L2 9Z" /><path d="M6 11v5c3 2.5 9 2.5 12 0v-5M22 9v6" /></>,
  skills: <><path d="m8 6-5 6 5 6M16 6l5 6-5 6M14 4l-4 16" /></>,
  contact: <><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m4 7 8 6 8-6" /></>,
};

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
  return (
    <>
      <section className={`relative isolate ${profile?.portrait && portfolio?.portraitVisible === true ? "flex flex-col gap-7 sm:flex-row sm:items-center sm:gap-9" : "max-w-3xl"}`}>
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10 bg-[url('/portfolio-hero-waves.svg')] bg-cover bg-center opacity-80" />
        {profile?.portrait && portfolio?.portraitVisible === true && <Image src={`/api/portfolio/image?path=${encodeURIComponent(profile.portrait)}`}
          alt={`Portrait of ${profile.name}`} width={256} height={256} unoptimized priority
          className="relative z-10 aspect-square w-56 shrink-0 rounded-xl border border-stone-700 object-cover sm:w-64" />}
        <div className="relative z-10 min-w-0">
          <h1 className="text-4xl font-semibold tracking-tight sm:text-6xl">{profile?.name ?? "Portfolio"}</h1>
          {profile?.title && <p className="mt-3 text-xl text-stone-300 sm:text-2xl">{profile.title}</p>}
          {profile?.summary && <p className="mt-5 max-w-xl whitespace-pre-line text-base leading-7 text-stone-400">{profile.summary}</p>}
        </div>
      </section>
      {cards.length > 0 && (
        <nav className="mt-12" aria-label="Explore portfolio sections">
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            {cards.map(({ slug, title }) => (
            <li key={slug}>
              <Link href={`/${slug}`} aria-label={title}
                className="flex min-h-24 flex-col items-center justify-center gap-2 rounded-xl border border-stone-800 bg-stone-900/80 px-3 py-4 text-center text-sm font-medium text-stone-200 transition-colors hover:border-amber-200 hover:text-amber-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-200">
                <svg aria-hidden="true" viewBox="0 0 24 24" className="size-6 text-amber-200" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.6">
                  {sectionIcons[slug]}
                </svg>
                <span>{sectionLabels[slug]}</span>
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
        <VisitorChat displayName={profile?.name} topics={cards.map(({ slug }) => slug).filter((slug) => slug !== "contact")} />
      ) : null}
    </>
  );
}
