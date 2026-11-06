import Link from "next/link";
import type { ReactNode } from "react";
import { sections } from "./sections";

export default function PortfolioLayout({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-screen bg-stone-950 text-stone-100">
      <a href="#portfolio-main" className="sr-only focus:not-sr-only focus:absolute focus:z-10 focus:bg-amber-200 focus:p-3 focus:text-stone-950">
        Skip to content
      </a>
      <header className="border-b border-stone-800">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-x-6 gap-y-4 px-5 py-5 sm:px-8">
          <Link href="/" className="font-semibold text-amber-200">Portfolio Starter</Link>
          <nav aria-label="Portfolio">
            <ul className="flex flex-wrap gap-x-4 gap-y-2 text-sm text-stone-300">
              <li><Link className="hover:underline focus-visible:underline" href="/">Home</Link></li>
              {sections.map(({ slug, title }) => (
                <li key={slug}><Link className="hover:underline focus-visible:underline" href={`/${slug}`}>{title}</Link></li>
              ))}
            </ul>
          </nav>
        </div>
      </header>
      <main id="portfolio-main" tabIndex={-1} className="mx-auto max-w-5xl px-5 py-12 sm:px-8 sm:py-20">
        {children}
      </main>
      <footer className="border-t border-stone-800">
        <p className="mx-auto max-w-5xl px-5 py-5 text-sm text-stone-400 sm:px-8">Portfolio template · Sample content</p>
      </footer>
    </div>
  );
}
