import { notFound } from "next/navigation";
import { sections } from "../sections";

type Props = { params: Promise<{ section: string }> };

export function generateStaticParams() {
  return sections.map(({ slug }) => ({ section: slug }));
}

async function findSection(params: Props["params"]) {
  const { section } = await params;
  return sections.find(({ slug }) => slug === section) ?? notFound();
}

export async function generateMetadata({ params }: Props) {
  const section = await findSection(params);
  return { title: `${section.title} | Portfolio Starter`, description: section.description };
}

export default async function SectionPage({ params }: Props) {
  const section = await findSection(params);
  return (
    <>
      <p className="font-mono text-xs font-semibold tracking-widest text-amber-200 uppercase">Sample content</p>
      <h1 className="mt-4 text-4xl font-semibold tracking-tight sm:text-5xl">{section.title}</h1>
      <p className="mt-4 max-w-2xl leading-7 text-stone-300">{section.description}</p>
      <div className="mt-8 grid max-w-3xl gap-4">
        {section.entries.map(({ title, detail, body }) => (
          <article key={title} className="rounded-xl border border-stone-800 bg-stone-900 p-5">
            <h2 className="text-lg font-semibold">{title}</h2>
            <p className="mt-1 text-sm text-amber-200">{detail}</p>
            <p className="mt-3 leading-7 text-stone-300">{body}</p>
          </article>
        ))}
      </div>
    </>
  );
}
