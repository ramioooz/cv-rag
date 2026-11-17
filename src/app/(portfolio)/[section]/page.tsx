import type { ReactNode } from "react";
import { notFound } from "next/navigation";
import type { PortfolioProfile } from "../../../lib/portfolio/profile";
import { readPortfolio, sections } from "../sections";

type Props = { params: Promise<{ section: string }> };
type Section = (typeof sections)[number]["slug"];

const card = "rounded-xl border border-stone-800 bg-stone-900 p-5";
const publicLink = "break-words text-amber-200 underline underline-offset-4 hover:text-amber-100 focus-visible:outline-2 focus-visible:outline-offset-4";

async function findSection(params: Props["params"]) {
  const { section } = await params;
  return sections.find(({ slug }) => slug === section) ?? notFound();
}

export async function generateMetadata({ params }: Props) {
  const [section, state] = await Promise.all([findSection(params), readPortfolio()]);
  return {
    title: section.title + " | " + (state?.profile?.name ?? "Portfolio"),
    description: section.description,
  };
}

function SectionContent({ section, profile }: { section: Section; profile: PortfolioProfile }) {
  let content: ReactNode;
  switch (section) {
    case "experience":
      content = profile.experience.length > 0 && profile.experience.map(({ role, organization, period, summary }, index) => (
        <article key={index} className={card}>
          <h2 className="text-lg font-semibold">{role}</h2>
          {(organization || period) && (
            <p className="mt-1 text-sm text-amber-200">{[organization, period].filter(Boolean).join(" · ")}</p>
          )}
          {summary && <p className="mt-3 whitespace-pre-line leading-7 text-stone-300">{summary}</p>}
        </article>
      ));
      break;
    case "projects":
      content = profile.projects.length > 0 && profile.projects.map(({ name, description, url }, index) => (
        <article key={index} className={card}>
          <h2 className="text-lg font-semibold">{name}</h2>
          {description && <p className="mt-3 whitespace-pre-line leading-7 text-stone-300">{description}</p>}
          {url && <a className={publicLink + " mt-3 inline-block"} href={url} aria-label={"View project " + name}>View project</a>}
        </article>
      ));
      break;
    case "skills":
      content = profile.skills.length > 0 && (
        <ul className="flex flex-wrap gap-2">
          {profile.skills.map((skill, index) => (
            <li key={index} className="rounded-lg border border-stone-700 bg-stone-900 px-3 py-2">{skill}</li>
          ))}
        </ul>
      );
      break;
    case "contact": {
      const { email, url } = profile.contact ?? {};
      content = (email || url) && (
        <ul className={card + " space-y-3"}>
          {email && <li><a className={publicLink} href={"mailto:" + email}>{email}</a></li>}
          {url && <li><a className={publicLink} href={url}>Visit website</a></li>}
        </ul>
      );
      break;
    }
  }
  return content || <p className="text-stone-300">No {section === "contact" ? "public contact details" : section} published yet.</p>;
}

export default async function SectionPage({ params }: Props) {
  const [section, state] = await Promise.all([findSection(params), readPortfolio()]);
  return (
    <>
      <h1 className="text-4xl font-semibold tracking-tight sm:text-5xl">{section.title}</h1>
      <p className="mt-4 max-w-2xl leading-7 text-stone-300">{section.description}</p>
      <div className="mt-8 grid max-w-3xl gap-4">
        {state?.profile && <SectionContent section={section.slug} profile={state.profile} />}
      </div>
    </>
  );
}
