import Link from "next/link";
import VisitorChat from "./visitor-chat";
import { readPortfolio, visibleSections } from "./sections";

export const dynamic = "force-dynamic";

export async function generateMetadata() {
  const profile = (await readPortfolio())?.profile;
  return {
    title: profile?.name ?? "Portfolio",
    description: profile?.summary ?? "Professional experience, projects, and skills.",
  };
}

export default async function Home() {
  const profile = (await readPortfolio())?.profile;
  const cards = visibleSections(profile);
  return (
    <>
      <section className="max-w-3xl">
        <h1 className="text-4xl font-semibold tracking-tight sm:text-6xl">{profile?.name ?? "Portfolio"}</h1>
        {profile?.title && <p className="mt-3 text-xl text-stone-300 sm:text-2xl">{profile.title}</p>}
        {profile?.summary && <p className="mt-5 max-w-xl whitespace-pre-line text-base leading-7 text-stone-400">{profile.summary}</p>}
      </section>
      {cards.length > 0 && (
        <section className="mt-12 grid gap-3 sm:grid-cols-2" aria-label="Explore the portfolio">
          {cards.map(({ slug, title, description }) => (
            <Link key={slug} href={`/${slug}`} className="rounded-xl border border-stone-800 bg-stone-900 p-5 hover:border-amber-200 focus-visible:border-amber-200">
              <h2 className="text-lg font-semibold text-amber-200">{title}</h2>
              <p className="mt-2 leading-6 text-stone-300">{description}</p>
            </Link>
          ))}
        </section>
      )}
      <VisitorChat displayName={profile?.name} topics={cards.map(({ slug }) => slug).filter((slug) => slug !== "contact")} />
    </>
  );
}
