import type { ReactNode } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { ExperienceDetail, PortfolioProfile } from "../../../lib/portfolio/profile";
import { readPortfolio, sections, visibleSections } from "../sections";

type Props = { params: Promise<{ section: string }> };
type Section = (typeof sections)[number]["slug"];

const card = "min-w-0 rounded-2xl border border-[#443931] bg-[#1b1714] p-5 wrap-anywhere sm:p-8";
const publicLink = "break-words text-amber-200 underline underline-offset-4 hover:text-amber-100 focus-visible:outline-2 focus-visible:outline-offset-4";

async function findSection(params: Props["params"]) {
  const { section } = await params;
  return sections.find(({ slug }) => slug === section) ?? notFound();
}

async function readSection(params: Props["params"]) {
  const [section, state] = await Promise.all([findSection(params), readPortfolio()]);
  if (state?.status !== "published" || !visibleSections(state.profile).some(({ slug }) => slug === section.slug)) {
    notFound();
  }
  return { section, profile: state.profile };
}

export async function generateMetadata({ params }: Props) {
  const { section, profile } = await readSection(params);
  return {
    title: section.title + " | " + profile.name,
    description: section.description,
  };
}

function ExperienceDetails({ details, summary }: { details?: ExperienceDetail[]; summary?: string }) {
  const blocks: { kind: ExperienceDetail["kind"]; items: string[] }[] = [];
  for (const { kind, text } of details ?? []) {
    const last = blocks.at(-1);
    if (kind !== "paragraph" && last?.kind === kind) last.items.push(text);
    else blocks.push({ kind, items: [text] });
  }
  if (!blocks.length && summary) blocks.push({ kind: "paragraph", items: [summary] });
  if (!blocks.length) return null;

  return (
    <div className="mt-3 space-y-3 max-w-[67ch] leading-relaxed text-[#b9afa4]">
      {blocks.map(({ kind, items }, index) => {
        if (kind === "paragraph") return <p key={index} className="whitespace-pre-line">{items[0]}</p>;
        const List = kind === "numbered" ? "ol" : "ul";
        return (
          <List key={index} className={(kind === "numbered" ? "list-decimal" : "list-disc") + " space-y-1 pl-5"}>
            {items.map((item, itemIndex) => <li key={itemIndex} className="whitespace-pre-line">{item}</li>)}
          </List>
        );
      })}
    </div>
  );
}

function SectionContent({ section, profile }: { section: Section; profile: PortfolioProfile }) {
  let content: ReactNode;
  switch (section) {
    case "experience":
      content = profile.experience.length > 0 && profile.experience.map(({ role, organization, period, summary, details }, index) => (
        <article key={index} className={card}>
          {(organization || period) && (
            <p className="mb-2 text-sm text-[#ffdc91]">{[period, organization].filter(Boolean).join(" · ")}</p>
          )}
          <h2 className="text-xl leading-tight font-bold sm:text-2xl">{role}</h2>
          <ExperienceDetails details={details} summary={summary} />
        </article>
      ));
      break;
    case "projects":
      content = profile.projects.length > 0 && profile.projects.map(({ name, description, url }, index) => (
        <article key={index} className={card}>
          <h2 className="text-xl leading-tight font-bold sm:text-2xl">{name}</h2>
          {description && <p className="mt-4 whitespace-pre-line max-w-[67ch] leading-relaxed text-[#b9afa4]">{description}</p>}
          {url && <a className={publicLink + " mt-3 inline-block"} href={url} aria-label={"View project " + name}>View project</a>}
        </article>
      ));
      break;
    case "education":
      content = profile.education && profile.education.length > 0 && profile.education.map(({ qualification, institution, period, details }, index) => (
        <article key={index} className={card}>
          <h2 className="text-xl leading-tight font-bold sm:text-2xl">{qualification}</h2>
          {(institution || period) && <p className="mt-1 text-sm text-amber-200">{[institution, period].filter(Boolean).join(" · ")}</p>}
          {details && <p className="mt-4 whitespace-pre-line max-w-[67ch] leading-relaxed text-[#b9afa4]">{details}</p>}
        </article>
      ));
      break;
    case "skills":
      content = profile.skills.length > 0 && (
        <ul className={card + " flex flex-wrap gap-2"}>
          {profile.skills.map((skill, index) => (
            <li key={index} className="rounded-lg border border-[#443931] px-3 py-2">{skill}</li>
          ))}
        </ul>
      );
      break;
    case "contact": {
      const { email, phone, url, location } = profile.contact ?? {};
      content = (email || phone || url || location) && (
        <ul className={card + " space-y-3"}>
          {email && <li><a className={publicLink} href={"mailto:" + email}>{email}</a></li>}
          {phone && <li><a className={publicLink} href={"tel:" + phone.replace(/[^+\d]/g, "")}>{phone}</a></li>}
          {url && <li><a className={publicLink} href={url}>Visit website</a></li>}
          {location && <li>{location}</li>}
        </ul>
      );
      break;
    }
  }
  return content || <p className="text-stone-300">No {section === "contact" ? "public contact details" : section} published yet.</p>;
}

export default async function SectionPage({ params }: Props) {
  const { section, profile } = await readSection(params);
  return (
    <article>
      <Link href="/" className="mb-5 inline-flex items-center gap-2 text-sm font-medium text-amber-200 hover:text-amber-100 hover:underline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-amber-200">
        Back to portfolio
      </Link>
      <h1 className="text-[clamp(2.6rem,6vw,5.25rem)] leading-[1.06] font-medium tracking-[-.06em] wrap-anywhere">{section.title}</h1>
      <p className="mt-4 max-w-2xl leading-7 text-[#b9afa4]">{section.description}</p>
      <div className={`mt-8 grid max-w-[52rem] gap-4 ${section.slug === "experience" ? "border-l border-[#7d6240] pl-3 sm:pl-6" : ""}`}>
        <SectionContent section={section.slug} profile={profile} />
      </div>
    </article>
  );
}
