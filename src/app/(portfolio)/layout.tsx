import Link from "next/link";
import type { ReactNode } from "react";
import { readActiveResumeDownload } from "../../lib/resume/download";
import { formatStarCount, readSourceRepositoryStarCount, sourceRepositoryUrl } from "../../lib/portfolio/source-repository";
import { readPortfolio, visibleSections } from "./sections";

export default async function PortfolioLayout({ children }: { children: ReactNode }) {
  const [state, download] = await Promise.all([
    readPortfolio(), readActiveResumeDownload().catch(() => null),
  ]);
  const downloadId = state?.status === "published" && download?.approved && download.storagePath
    && download.activeResumeId === state.activeResumeId
    ? download.activeResumeId : null;
  const repositoryLinkVisible = state?.repositoryLinkVisible !== false;
  const starCount = repositoryLinkVisible ? await readSourceRepositoryStarCount() : null;
  const starLabel = starCount === null ? "" : `, ${starCount} ${starCount === 1 ? "star" : "stars"}`;
  const name = state?.profile?.name ?? "Portfolio";
  return (
    <div className="flex min-h-screen flex-col bg-stone-950 text-stone-100">
      <a href="#portfolio-main" className="sr-only focus:not-sr-only focus:fixed focus:top-0 focus:left-0 focus:z-30 focus:bg-amber-200 focus:p-3 focus:text-stone-950">
        Skip to content
      </a>
      <header className="sticky top-0 z-20 border-b border-stone-800 bg-stone-950">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-x-6 gap-y-4 px-5 py-4 sm:px-8">
          <Link href="/" className="font-semibold text-amber-200">{name}</Link>
          <nav aria-label="Portfolio navigation">
            <ul className="flex flex-wrap items-center gap-2 text-sm text-stone-300 sm:gap-3">
              <li>
                <details name="portfolio-menu" className="group relative">
                  <summary className="flex cursor-pointer list-none items-center gap-2 rounded-lg px-3 py-2 hover:text-amber-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-200 [&::-webkit-details-marker]:hidden">
                    Explore
                    <svg aria-hidden="true" viewBox="0 0 16 16" className="size-4 transition-transform group-open:rotate-180" fill="none">
                      <path d="m4 6 4 4 4-4" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" />
                    </svg>
                  </summary>
                  <ul className="absolute right-0 top-full z-30 mt-2 min-w-56 rounded-xl border border-stone-700 bg-stone-900 p-2 shadow-xl">
                    <li><Link className="block rounded-lg px-3 py-2 hover:bg-stone-800 hover:text-amber-200 focus-visible:outline-2 focus-visible:outline-amber-200" href="/">Home</Link></li>
                    {visibleSections(state?.profile).map(({ slug, title }) => (
                      <li key={slug}><Link className="block rounded-lg px-3 py-2 hover:bg-stone-800 hover:text-amber-200 focus-visible:outline-2 focus-visible:outline-amber-200" href={`/${slug}`}>{title}</Link></li>
                    ))}
                  </ul>
                </details>
              </li>
              <li>
                <details name="portfolio-menu" className="group relative">
                  <summary className="flex cursor-pointer list-none items-center gap-2 rounded-lg px-3 py-2 hover:text-amber-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-200 [&::-webkit-details-marker]:hidden">
                    More
                    <svg aria-hidden="true" viewBox="0 0 16 16" className="size-4 transition-transform group-open:rotate-180" fill="none">
                      <path d="m4 6 4 4 4-4" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" />
                    </svg>
                  </summary>
                  <ul className="absolute right-0 top-full z-30 mt-2 min-w-56 rounded-xl border border-stone-700 bg-stone-900 p-2 shadow-xl">
                    <li><Link className="block rounded-lg px-3 py-2 hover:bg-stone-800 hover:text-amber-200 focus-visible:outline-2 focus-visible:outline-amber-200" href="/privacy">Privacy information</Link></li>
                    {repositoryLinkVisible && <li><a className="block rounded-lg px-3 py-2 hover:bg-stone-800 hover:text-amber-200 focus-visible:outline-2 focus-visible:outline-amber-200" href={sourceRepositoryUrl} target="_blank" rel="noopener noreferrer">Source repository</a></li>}
                  </ul>
                </details>
              </li>
              {repositoryLinkVisible && <li>
                <a href={sourceRepositoryUrl} target="_blank" rel="noopener noreferrer"
                  aria-label={`Original portfolio starter repository on GitHub${starLabel}`}
                  className="inline-flex items-center gap-2 whitespace-nowrap rounded-lg border border-amber-200 px-3 py-2 font-medium text-amber-200 hover:bg-amber-200 hover:text-stone-950 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-200">
                  <span>GitHub</span>
                  {starCount !== null && <span aria-label={`${starCount} ${starCount === 1 ? "star" : "stars"}`}>★ {formatStarCount(starCount)}</span>}
                </a>
              </li>}
              {downloadId && <li>
                <a href={`/api/resume/download?ingestionId=${downloadId}&disposition=inline`} target="_blank" rel="noreferrer"
                  className="inline-flex items-center whitespace-nowrap rounded-lg border border-amber-200 px-3 py-2 font-medium text-amber-200 hover:bg-amber-200 hover:text-stone-950 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-200">
                  View CV
                </a>
              </li>}
            </ul>
          </nav>
        </div>
        {!state && <p className="mx-auto max-w-5xl px-5 pb-4 text-sm text-stone-300 sm:px-8">The portfolio profile is temporarily unavailable.</p>}
      </header>
      <main id="portfolio-main" tabIndex={-1} className="mx-auto w-full max-w-5xl flex-1 scroll-mt-28 px-5 py-12 sm:scroll-mt-20 sm:px-8 sm:py-20">
        {children}
      </main>
      <footer className="border-t border-stone-800">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-x-6 gap-y-3 px-5 py-6 text-sm text-stone-500 sm:px-8">
          <p>© {new Date().getFullYear()} {name}</p>
          <ul className="flex flex-wrap items-center gap-x-5 gap-y-2">
            <li><Link href="/privacy" className="underline underline-offset-4 hover:text-stone-300">Privacy information</Link></li>
            {repositoryLinkVisible && <li><a href={sourceRepositoryUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 underline underline-offset-4 hover:text-stone-300">
              <span aria-hidden="true">★</span> Source repository
            </a></li>}
          </ul>
        </div>
      </footer>
    </div>
  );
}
