import Link from "next/link";
import VisitorChat from "./visitor-chat";
import { sections } from "./sections";

export default function Home() {
  return (
    <>
      <section className="max-w-3xl">
        <p className="font-mono text-xs font-semibold tracking-widest text-amber-200 uppercase">Sample portfolio</p>
        <h1 className="mt-4 text-4xl font-semibold tracking-tight sm:text-6xl">Your Name</h1>
        <p className="mt-3 text-xl text-stone-300 sm:text-2xl">Software engineer</p>
        <p className="mt-5 max-w-xl text-base leading-7 text-stone-400">
          Replace this introduction with what you build, the problems you like to solve, and the work you want visitors to see first.
        </p>
      </section>
      <section className="mt-12 grid gap-3 sm:grid-cols-2" aria-label="Explore the portfolio">
        {sections.map(({ slug, title, description }) => (
          <Link key={slug} href={`/${slug}`} className="rounded-xl border border-stone-800 bg-stone-900 p-5 hover:border-amber-200 focus-visible:border-amber-200">
            <h2 className="text-lg font-semibold text-amber-200">{title}</h2>
            <p className="mt-2 leading-6 text-stone-300">{description}</p>
          </Link>
        ))}
      </section>
      <VisitorChat />
    </>
  );
}
