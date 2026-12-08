import Link from "next/link";
import Image from "next/image";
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
        <section className="mt-12 grid gap-3 sm:grid-cols-2" aria-label="Explore the portfolio">
          {cards.map(({ slug, title, description }) => (
            <Link key={slug} href={`/${slug}`} className="rounded-xl border border-stone-800 bg-stone-900 p-5 hover:border-amber-200 focus-visible:border-amber-200">
              <h2 className="text-lg font-semibold text-amber-200">{title}</h2>
              <p className="mt-2 leading-6 text-stone-300">{description}</p>
            </Link>
          ))}
        </section>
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
