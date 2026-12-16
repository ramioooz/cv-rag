import Link from "next/link";
import type { ReactNode } from "react";
import { readActiveResumeDownload } from "../../lib/resume/download";
import { PortfolioIcon } from "./icons";
import AskChatLink from "./ask-chat-link";
import SmoothScroll from "./smooth-scroll";
import { readPortfolio, visibleSections } from "./sections";

export default async function PortfolioLayout({ children }: { children: ReactNode }) {
  const [state, download] = await Promise.all([
    readPortfolio(), readActiveResumeDownload().catch(() => null),
  ]);
  const downloadId = state?.status === "published" && download?.approved && download.storagePath
    && download.activeResumeId === state.activeResumeId
    ? download.activeResumeId : null;
  const repositoryLinkVisible = state?.repositoryLinkVisible !== false;
  const name = state?.profile?.name ?? "Portfolio";
  const initials = name.trim().split(/\s+/).slice(0, 2).map((part) => Array.from(part)[0]).join("").toUpperCase();
  const availableSections = visibleSections(state?.profile);
  const action = "inline-flex min-h-11 items-center whitespace-nowrap rounded-[.55rem] border border-[#82663f] px-[.95rem] text-[.9rem] leading-[1.6] max-[550px]:px-[.6rem] text-[#ffdc91] transition-colors hover:bg-[#ffdc91] hover:text-[#20170d] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-200";
  return (
    <div className="flex min-h-screen flex-col bg-[#100e0d] text-base leading-[1.6] text-[#f6efe6] subpixel-antialiased">
      <SmoothScroll />
      <a href="#portfolio-main" className="sr-only focus:not-sr-only focus:fixed focus:top-0 focus:left-0 focus:z-30 focus:bg-amber-200 focus:p-3 focus:text-stone-950">
        Skip to content
      </a>
      <header className="relative z-20">
        <div className="mx-auto flex min-h-20 w-[calc(100%-2rem)] max-w-6xl flex-wrap items-center justify-between gap-2 border-b border-[#443931] py-3 sm:w-[calc(100%-3rem)]">
          <Link href="/" className="flex min-w-0 items-center gap-[.7rem] font-heading text-base/[1.6] font-[650] max-[700px]:text-[1.25rem] wrap-anywhere">
            <span aria-hidden="true" className="grid size-[2.2rem] shrink-0 place-items-center rounded-[.65rem] border border-[#624a30] bg-[#332719] text-xs text-[#ffdc91]">{initials}</span>
            {name}
          </Link>
          <nav aria-label="Portfolio navigation" className="ml-auto max-w-full max-[550px]:w-full">
            <ul className="flex flex-wrap items-center justify-end gap-[.65rem] text-[.9rem] leading-[1.6] text-[#b9afa4] max-[550px]:gap-[.35rem]">
              {availableSections.length > 0 && <li>
                <details name="portfolio-menu" className="group relative">
                  <summary className="flex min-h-11 cursor-pointer list-none items-center gap-[.35rem] px-[.85rem] py-[.65rem] text-[#f6efe6] max-[550px]:px-[.6rem] hover:text-[#ffdc91] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-200 [&::-webkit-details-marker]:hidden">
                    Explore
                    <PortfolioIcon name="chevron" className="size-4 transition-transform group-open:rotate-180" />
                  </summary>
                  <ul className="absolute right-0 top-full z-30 mt-[.45rem] min-w-40 rounded-[.65rem] border border-[#443931] bg-[#1d1815] p-[.35rem] shadow-[0_.75rem_2rem_#0006]">
                    {availableSections.map(({ slug, title }) => (
                      <li key={slug}><Link className="flex items-center gap-3 rounded-md px-3 py-2 text-[#f6efe6] hover:bg-[#332719] hover:text-[#ffdc91] focus-visible:outline-2 focus-visible:outline-amber-200" href={`/${slug}`}>
                        <PortfolioIcon name={slug} className="size-4 shrink-0 text-[#ffdc91]" />{title}
                      </Link></li>
                    ))}
                  </ul>
                </details>
              </li>}
              <li>
                <details name="portfolio-menu" className="group relative">
                  <summary className="flex min-h-11 cursor-pointer list-none items-center gap-[.35rem] px-[.85rem] py-[.65rem] text-[#f6efe6] max-[550px]:px-[.6rem] hover:text-[#ffdc91] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-200 [&::-webkit-details-marker]:hidden">
                    More
                    <PortfolioIcon name="chevron" className="size-4 transition-transform group-open:rotate-180" />
                  </summary>
                  <ul className="absolute right-0 top-full z-30 mt-[.45rem] min-w-40 rounded-[.65rem] border border-[#443931] bg-[#1d1815] p-[.35rem] shadow-[0_.75rem_2rem_#0006]">
                    {downloadId && <li>
                      <a href={`/api/resume/download?ingestionId=${downloadId}&disposition=inline`} target="_blank" rel="noreferrer"
                        className="flex items-center gap-3 rounded-md px-3 py-2 text-[#f6efe6] hover:bg-[#332719] hover:text-[#ffdc91] focus-visible:outline-2 focus-visible:outline-amber-200">
                        <PortfolioIcon name="cv" className="size-4 shrink-0 text-[#ffdc91]" />View CV
                      </a>
                    </li>}
                    <li><Link className="flex items-center gap-3 rounded-md px-3 py-2 text-[#f6efe6] hover:bg-[#332719] hover:text-[#ffdc91] focus-visible:outline-2 focus-visible:outline-amber-200" href="/privacy">
                      <PortfolioIcon name="privacy" className="size-4 shrink-0 text-[#ffdc91]" />Privacy information
                    </Link></li>

                  </ul>
                </details>
              </li>
              <li><Link href="/admin" target="_blank" rel="noopener noreferrer" className={`${action} gap-2`}>
                <PortfolioIcon name="settings" className="size-4 shrink-0" />Admin
                <PortfolioIcon name="external" className="size-4 shrink-0" />
              </Link></li>
              {state?.status === "published" && <li>
                <AskChatLink className={`${action} gap-2`} />
              </li>}
            </ul>
          </nav>
        </div>
        {!state && <p className="mx-auto max-w-5xl px-5 pb-4 text-sm text-stone-300 sm:px-8">The portfolio profile is temporarily unavailable.</p>}
      </header>
      <main id="portfolio-main" tabIndex={-1} className="mx-auto w-[calc(100%-3rem)] max-w-6xl flex-1 pb-8 pt-8 has-[#portfolio-hero]:pt-0 max-[700px]:w-[calc(100%-2rem)] sm:pb-14 sm:pt-14">
        {children}
      </main>
      <footer>
        <div className="mx-auto grid w-[calc(100%-2rem)] max-w-6xl grid-cols-1 items-center gap-3 border-t border-[#443931] py-6 text-[.875rem] text-[#b9afa4] sm:w-[calc(100%-3rem)] md:grid-cols-[1fr_auto_1fr]">
          <p>© {new Date().getFullYear()} {name}</p>
          <div className="md:text-center">
            {repositoryLinkVisible && <span className="inline-flex items-center gap-2">Powered by <a href="https://cvrag.com" target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg border border-amber-200 px-3 py-2 font-medium text-amber-200 hover:bg-amber-200 hover:text-stone-950 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-200"><PortfolioIcon name="globe" className="size-4" />CV-RAG <PortfolioIcon name="external" className="size-4" /></a></span>}
          </div>
          <div className="md:text-right"><Link href="/privacy" className="underline underline-offset-4 hover:text-stone-300">Privacy information</Link></div>
        </div>
      </footer>
    </div>
  );
}
