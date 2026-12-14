import Link from "next/link";

export default function PortfolioNotFound() {
  return (
    <section className="flex min-h-[55vh] flex-col items-center justify-center text-center" aria-labelledby="not-found-title">
      <div className="flex items-center gap-5">
        <h1 id="not-found-title" className="text-[clamp(2.6rem,6vw,5.25rem)] leading-[1.06] font-medium tracking-[-.06em]">404</h1>
        <span aria-hidden="true" className="h-12 border-l border-[#443931]" />
        <p className="text-[#b9afa4]">This page could not be found.</p>
      </div>
      <Link href="/" className="mt-8 inline-flex items-center gap-2 rounded-lg border border-amber-200 px-5 py-3 font-medium text-amber-200 hover:bg-amber-200 hover:text-stone-950 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-amber-200">
        Back to portfolio
      </Link>
    </section>
  );
}
