"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import type { ActivePortfolioProfile, ContactField, ExperienceDetail, PortfolioDraft, PortfolioProfile } from "../../lib/portfolio/profile";

const inputStyle = "block w-full rounded-lg border border-stone-600 bg-stone-950 px-3 py-2 focus-visible:outline-2 focus-visible:outline-amber-200";
const secondary = "rounded-lg border border-stone-600 px-3 py-2 text-sm hover:border-amber-200 focus-visible:outline-2 focus-visible:outline-amber-200 disabled:opacity-50";
const footerSecondary = "rounded-lg border border-stone-600 px-4 py-2 text-base font-semibold hover:border-amber-200 focus-visible:outline-2 focus-visible:outline-amber-200 disabled:opacity-50";
const primary = "rounded-lg bg-amber-200 px-4 py-2 font-semibold text-stone-950 hover:bg-amber-100 focus-visible:outline-2 focus-visible:outline-amber-200 disabled:opacity-50";
const footerAction = "inline-flex min-h-10 items-center justify-center text-base font-semibold";
const sectionCard = "space-y-4 sm:space-y-5 rounded-xl border border-[#504737] bg-gradient-to-br from-[#211e19] to-[#191714] px-4 pb-4 sm:px-5 sm:pb-5";
const contactSectionCard = "space-y-3 rounded-xl border border-[#504737] bg-gradient-to-br from-[#211e19] to-[#191714] px-4 pb-4 sm:px-5 sm:pb-5";
const sectionLegend = "px-0 text-lg font-semibold text-amber-200";
const nestedCard = "space-y-3 rounded-xl border border-[#625847] bg-[#26231b] p-4";
const editorActionBar = "flex flex-col gap-3 rounded-xl border border-[#504737] bg-[#211e19] p-4 sm:p-5";

type SectionIconName = "profile" | "contact" | "experience" | "education" | "projects" | "skills";

function SectionIcon({ name }: { name: SectionIconName }) {
  const common = { fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5 shrink-0 text-amber-200" {...common}>
      {name === "profile" && <><circle cx="12" cy="8" r="3.5" /><path d="M5 20a7 7 0 0 1 14 0" /></>}
      {name === "contact" && <><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m4 7 8 6 8-6" /></>}
      {name === "experience" && <><rect x="3" y="7" width="18" height="14" rx="2" /><path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M3 12h18M10 12v2h4v-2" /></>}
      {name === "education" && <><path d="m2 9 10-5 10 5-10 5L2 9Z" /><path d="M6 11v5c3.5 3 8.5 3 12 0v-5M22 9v6" /></>}
      {name === "projects" && <><path d="m12 3 9 5-9 5-9-5 9-5Z" /><path d="m3 12 9 5 9-5M3 16l9 5 9-5" /></>}
      {name === "skills" && <><path d="m8 5-6 7 6 7M16 5l6 7-6 7M14 4l-4 16" /></>}
    </svg>
  );
}

const experienceFields = [
  { key: "role", label: "Role", maxLength: 160, required: true },
  { key: "organization", label: "Organization", maxLength: 160 },
  { key: "period", label: "Period", maxLength: 100 },
] as const;
const projectFields = [
  { key: "name", label: "Project name", maxLength: 160, required: true },
  { key: "description", label: "Description", maxLength: 2000 },
  { key: "url", label: "Public project URL (HTTPS)", maxLength: 2048 },
] as const;
const contactFields = [
  { key: "email", label: "Email", type: "email", maxLength: 254 },
  { key: "phone", label: "Phone", type: "text", maxLength: 32 },
  { key: "location", label: "City / region", type: "text", maxLength: 120 },
] as const;
const educationFields = [
  { key: "qualification", label: "Qualification or certificate", maxLength: 160, required: true },
  { key: "institution", label: "Institution or issuer", maxLength: 160 },
  { key: "period", label: "Date or period", maxLength: 100 },
] as const;

function Field({ label, value, onChange, maxLength, required, type = "text" }: {
  label: string;
  value?: string;
  onChange: (value: string) => void;
  maxLength: number;
  required?: boolean;
  type?: "text" | "url" | "email";
}) {
  return (
    <label className="block space-y-1 text-sm">
      <span>{label}</span>
      <input className={inputStyle} type={type} value={value ?? ""} required={required}
        maxLength={maxLength} onChange={(event) => onChange(event.target.value)} />
    </label>
  );
}

function clean<T extends object>(fields: T) {
  return Object.fromEntries(Object.entries(fields).flatMap(([key, value]) =>
    typeof value === "string" && value.trim() ? [[key, value.trim()]] : []));
}

async function requestAction(body: object) {
  const response = await fetch("/api/admin/profile", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result) {
    const message = result?.error ?? (response.status === 401
      ? "Your session expired. Sign in again." : "The request could not be completed. Try again.");
    const diagnostics = [
      typeof result?.code === "string" ? `Code: ${result.code}` : null,
      typeof result?.invalidField === "string" ? `Field: ${result.invalidField}` : null,
      typeof result?.privacyCategories === "string" ? `Detected: ${result.privacyCategories}` : null,
      typeof result?.requestId === "string" ? `Reference: ${result.requestId}` : null,
    ].filter(Boolean);
    throw new Error(diagnostics.length ? `${message} (${diagnostics.join(" · ")})` : message);
  }
  return result;
}

export default function ProfileEditor({ active, chatConfiguration = { provider: "google", model: "gemini-3.1-flash-lite" }, chatModelLabel = "Gemini 3.1 Flash Lite", preparedIngestionId, publicPdfApproved, onBackToTesting, onComplete, transitionPending = false }: {
  active: ActivePortfolioProfile | null;
  chatConfiguration?: { provider: string; model: string };
  chatModelLabel?: string;
  preparedIngestionId?: string;
  publicPdfApproved?: boolean;
  onBackToTesting?: () => void;
  onComplete?: () => void;
  transitionPending?: boolean;
}) {
  const preparedReview = Boolean(preparedIngestionId);
  const initial = active?.profile;
  const [draft, setDraft] = useState<PortfolioDraft>(initial ?? { experience: [], education: [], projects: [], skills: [] });
  const [skills, setSkills] = useState(initial?.skills.join("\n") ?? "");
  const [contact, setContact] = useState<NonNullable<PortfolioProfile["contact"]>>(initial?.contact ?? {});
  const [publicFields, setPublicFields] = useState<readonly ContactField[]>(() => initial?.publicContactFields
    ?? (active?.contactVisible === false ? [] : contactFields.filter(({ key }) => initial?.contact?.[key]).map(({ key }) => key)));
  const portrait = initial?.portrait;
  const pdfApproved = preparedReview ? publicPdfApproved ?? true : publicPdfApproved ?? false;
  const [pending, setPending] = useState<"draft" | "publish" | null>(null);
  const [preparedDraftGenerated, setPreparedDraftGenerated] = useState(false);
  const [feedback, setFeedback] = useState<{ action: "draft" | "publish"; error?: string } | null>(null);
  const [saved, setSaved] = useState(false);
  const ingestionId = preparedIngestionId ?? active?.activeResumeId;

  async function run(action: "draft" | "publish", extra: object = {}) {
    setFeedback(null);
    if (action === "publish") setSaved(false);
    setPending(action);
    try {
      const requestActionName = preparedReview
        ? action === "draft" ? "draft_prepared" : "publish_prepared"
        : action;
      const result = await requestAction({ action: requestActionName, ingestionId, ...extra });
      if (action === "draft") {
        const generated: PortfolioDraft = result.draft;
        setDraft(generated);
        setSkills(generated.skills.join("\n"));
        setPublicFields(current => current.filter(key => contact[key] === generated.contact?.[key]));
        setContact(generated.contact ?? {});
        if (preparedReview) setPreparedDraftGenerated(true);
      } else {
        setSaved(true);
        onComplete?.();
      }
      setFeedback({ action });
    } catch (cause) {
      setFeedback({ action, error: cause instanceof Error ? cause.message : "Try again." });
    } finally {
      setPending(null);
    }
  }

  function publish(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (preparedReview && !preparedDraftGenerated) {
      setFeedback({ action: "publish", error: "Generate a draft from the approved chunks before publishing." });
      return;
    }
    const savedContact = clean({ email: contact.email, phone: contact.phone, location: contact.location });
    void run("publish", {
      profile: {
        ...clean({ name: draft.name, title: draft.title, summary: draft.summary }),
        ...(portrait && { portrait }),
        experience: draft.experience.map(({ details, ...role }) => {
          const kind = details?.[0]?.kind ?? "bullet";
          const cleanedDetails = (details ?? []).map(({ text }) => ({ kind, text: text.trim() })).filter(({ text }) => text);
          return { ...clean(role), ...(cleanedDetails.length > 0 && { details: cleanedDetails }) };
        }),
        projects: draft.projects.map(clean),
        education: (draft.education ?? []).map(clean),
        skills: skills.split("\n").map((skill) => skill.trim()).filter(Boolean),
        ...(Object.keys(savedContact).length > 0 && { contact: savedContact }),
        publicContactFields: publicFields.filter(key => savedContact[key]),
      },
      publicPdfApproved: pdfApproved,
    });
  }

  function updateList<K extends "experience" | "education" | "projects">(key: K, items: PortfolioDraft[K]) {
    setDraft((current) => ({ ...current, [key]: items }));
  }

  return (
    <form onSubmit={publish} className="flex flex-col gap-4">
      <section className="space-y-4 rounded-xl border border-[#504737] bg-gradient-to-br from-[#211e19] to-[#191714] p-5 sm:p-6" aria-labelledby="profile-title">
      <div className="flex flex-wrap items-center gap-3">
        <div className="inline-flex items-center gap-1.5">
          <SectionIcon name="profile" />
          <h2 id="profile-title" className="text-xl font-semibold text-amber-200">Portfolio profile</h2>
        </div>
        {ingestionId && <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium ${saved || active?.status === "published"
          ? "border-emerald-700 bg-emerald-950/60 text-emerald-300"
          : "border-amber-700 bg-amber-950/40 text-amber-200"}`}>
          <span aria-hidden="true" className={`size-1.5 rounded-full ${saved || active?.status === "published" ? "bg-emerald-300" : "bg-amber-200"}`} />
          {saved || active?.status === "published" ? "Published" : "Draft"}
        </span>}
      </div>
      {!active && !preparedReview && <p role="alert">Could not load the profile. Refresh the page and try again.</p>}
      {active?.status === "no_resume" && <p>Approve and publish a resume above to start a profile.</p>}
      {ingestionId && (
        <>
          {!preparedReview && (saved || active?.status === "published") && <p className="text-sm font-medium text-emerald-300">The résumé and portfolio profile are published.</p>}
          <p className="text-sm text-stone-300">{preparedReview
            ? "Generate a draft from the approved chunks, then review and edit the profile fields. This does not publish the résumé or profile."
            : "Generate a draft from the published resume or fill in the fields yourself. Generating a draft replaces the profile fields in this editor."}</p>
          <div className="flex flex-wrap items-center gap-3 rounded-lg border border-stone-700 bg-stone-950/70 p-3">
            <span aria-hidden="true" className="grid size-10 shrink-0 place-items-center rounded-lg border border-amber-200/20 bg-amber-200/[0.07] text-amber-200">
              <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="M12 3a7 7 0 0 0-4 12.75V19h8v-3.25A7 7 0 0 0 12 3Z"/><path d="M9 22h6M9 8h.01M15 8h.01M9 12h.01M15 12h.01"/></svg>
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-sm text-stone-400">Draft generation model</p>
              <p className="font-medium text-stone-100">{chatConfiguration.provider} · {chatModelLabel}</p>
              <p className="text-sm text-stone-400">This model will turn approved chunks into a profile draft for your review.</p>
            </div>
            <Link href="/admin/provider-settings" className="rounded-lg border border-stone-600 px-3 py-2 text-sm font-medium hover:border-amber-200 hover:text-amber-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-200">Change</Link>
          </div>
          <button className={`${primary} ${footerAction}`} type="button" disabled={pending !== null} onClick={() => void run("draft")}>
            {preparedReview ? "Generate draft from approved chunks" : "Generate draft from resume"}
          </button>
          <div role="status">
            {pending === "draft" && "Generating draft…"}
            {feedback?.action === "draft" && !feedback.error && (preparedReview ? "Draft ready. Review and edit each field." : "Draft ready. Review and edit each field before publishing.")}
          </div>
          {feedback?.action === "draft" && feedback.error && <p role="alert" className="text-red-300">{feedback.error}</p>}
          <fieldset disabled={pending !== null || (preparedReview && saved)} className="space-y-5">
            <fieldset className={sectionCard}>
              <legend className={sectionLegend}><span className="inline-flex items-center gap-1.5"><SectionIcon name="profile" />Profile details</span></legend>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Name" required maxLength={120} value={draft.name}
                  onChange={(name) => setDraft({ ...draft, name })} />
                <Field label="Professional title" maxLength={160} value={draft.title}
                  onChange={(title) => setDraft({ ...draft, title })} />
              </div>
              <label className="block space-y-1 text-sm">
                <span>Introduction</span>
                <textarea className={inputStyle} rows={3} maxLength={2000} value={draft.summary ?? ""}
                  onChange={(event) => setDraft({ ...draft, summary: event.target.value })} />
              </label>
            </fieldset>
            {contactFields.some(({ key }) => contact[key] !== undefined) && (
              <fieldset className={contactSectionCard}>
                <legend className={sectionLegend}><span className="inline-flex items-center gap-1.5"><SectionIcon name="contact" />Contact details</span></legend>
                {contactFields.filter(({ key }) => contact[key] !== undefined).map(({ key, label, type, maxLength }) => (
                  <div key={key} className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
                    <Field label={label} type={type} maxLength={maxLength} value={contact[key]} onChange={(value) => {
                      setContact(previous => ({ ...previous, [key]: value }));
                      if (!value.trim()) setPublicFields(previous => previous.filter(field => field !== key));
                    }} />
                    <label className="flex min-h-10 items-center gap-2 text-sm">
                      <input type="checkbox" role="switch" aria-label={`Show ${label.toLowerCase()} on website`}
                        checked={publicFields.includes(key)} disabled={!contact[key]?.trim()} onChange={event => {
                          const visible = event.target.checked;
                          setPublicFields(previous => visible ? [...previous, key] : previous.filter(field => field !== key));
                        }} className="peer sr-only" />
                      <span aria-hidden="true" className="relative h-6 w-10 shrink-0 rounded-full border border-stone-600 bg-stone-800 after:absolute after:left-1 after:top-1 after:size-3.5 after:rounded-full after:bg-stone-300 peer-checked:border-amber-200 peer-checked:bg-amber-300 peer-checked:after:translate-x-4 peer-checked:after:bg-stone-950 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-amber-200 peer-disabled:opacity-50" />
                      Show on website
                    </label>
                  </div>
                ))}
              </fieldset>
            )}
            <fieldset className={sectionCard}>
              <legend className={sectionLegend}><span className="inline-flex items-center gap-1.5"><SectionIcon name="experience" />Experience</span></legend>
                {draft.experience.map((item, index) => {
                  const details: ExperienceDetail[] = item.details ?? (item.summary ? [{ kind: "paragraph", text: item.summary }] : []);
                  const detailsKind = details[0]?.kind ?? "bullet";
                  function updateDetails(next: ExperienceDetail[]) {
                    updateList("experience", draft.experience.map((entry, i) =>
                      i === index ? { ...entry, summary: undefined, details: next } : entry));
                  }
                  return (
                    <fieldset key={index} className={nestedCard}>
                      <legend className="px-2 text-sm font-semibold text-amber-200">Role {index + 1}</legend>
                      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                        {experienceFields.map(({ key, ...field }) => <Field key={key} {...field} value={item[key]}
                          onChange={(value) => updateList("experience", draft.experience.map((entry, i) =>
                            index === i ? { ...entry, [key]: value } : entry))} />)}
                      </div>
                      <fieldset className={nestedCard}>
                        <legend className="px-2 text-sm font-semibold text-amber-200">Experience details</legend>
                        <label className="block space-y-1 text-sm sm:max-w-xs">
                          <span>Format</span>
                          <select className={inputStyle} value={detailsKind} onChange={(event) => {
                            const nextKind = event.target.value as ExperienceDetail["kind"];
                            updateDetails(details.length > 0
                              ? details.map((detail) => ({ ...detail, kind: nextKind }))
                              : [{ kind: nextKind, text: "" }]);
                          }}>
                            <option value="paragraph">Paragraph</option>
                            <option value="bullet">Bullet</option>
                            <option value="numbered">Numbered item</option>
                          </select>
                        </label>
                        <label className="block space-y-1 text-sm">
                          <span>Details (one point per line)</span>
                          <textarea aria-label="Experience details" aria-describedby={`experience-details-hint-${index}`}
                            className={inputStyle} rows={5} maxLength={48023} value={details.map(({ text }) => text).join("\n")}
                            onChange={(event) => {
                              const lines = event.target.value.split(/\r?\n/).filter((line) => line.trim());
                              updateDetails(lines.length > 0
                                ? lines.map((text) => ({ kind: detailsKind, text }))
                                : [{ kind: detailsKind, text: "" }]);
                            }} />
                        </label>
                        <p id={`experience-details-hint-${index}`} className="text-sm text-stone-300">
                          Enter one point per line.
                        </p>
                      </fieldset>
                    <button type="button" className={secondary} onClick={() => updateList("experience",
                      draft.experience.filter((_, i) => i !== index))}>Remove role</button>
                  </fieldset>
                  );
                })}
                <button type="button" className={secondary} disabled={draft.experience.length >= 30}
                  onClick={() => updateList("experience", [...draft.experience, { role: "" }])}>Add role</button>
              </fieldset>
            <fieldset className={sectionCard}>
              <legend className={sectionLegend}><span className="inline-flex items-center gap-1.5"><SectionIcon name="education" />Education &amp; credentials</span></legend>
                {(draft.education ?? []).map((item, index) => (
                  <fieldset key={index} className={nestedCard}>
                    <legend className="px-2 text-sm font-semibold text-amber-200">Education or credential {index + 1}</legend>
                    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                      {educationFields.map(({ key, ...field }) => <Field key={key} {...field} value={item[key]}
                        onChange={(value) => updateList("education", (draft.education ?? []).map((entry, i) =>
                          index === i ? { ...entry, [key]: value } : entry))} />)}
                    </div>
                    <label className="block space-y-1 text-sm">
                      <span>Additional details</span>
                      <textarea className={inputStyle} rows={2} maxLength={2000} value={item.details ?? ""}
                        onChange={(event) => updateList("education", (draft.education ?? []).map((entry, i) =>
                          index === i ? { ...entry, details: event.target.value } : entry))} />
                    </label>
                    <button type="button" className={secondary} onClick={() => updateList("education",
                      (draft.education ?? []).filter((_, i) => i !== index))}>Remove item</button>
                  </fieldset>
                ))}
                <button type="button" className={secondary} disabled={(draft.education ?? []).length >= 30}
                  onClick={() => updateList("education", [...(draft.education ?? []), { qualification: "" }])}>Add education or credential</button>
              </fieldset>
            <fieldset className={sectionCard}>
              <legend className={sectionLegend}><span className="inline-flex items-center gap-1.5"><SectionIcon name="projects" />Projects</span></legend>
                {draft.projects.map((item, index) => (
                  <fieldset key={index} className={nestedCard}>
                    <legend className="px-2 text-sm font-semibold text-amber-200">Project {index + 1}</legend>
                    {projectFields.map(({ key, ...field }) => <Field key={key} {...field} value={item[key]}
                      type={key === "url" ? "url" : "text"}
                      onChange={(value) => updateList("projects", draft.projects.map((entry, i) =>
                        index === i ? { ...entry, [key]: value } : entry))} />)}
                    <button type="button" className={secondary} onClick={() => updateList("projects",
                      draft.projects.filter((_, i) => i !== index))}>Remove project</button>
                  </fieldset>
                ))}
                <button type="button" className={secondary} disabled={draft.projects.length >= 30}
                  onClick={() => updateList("projects", [...draft.projects, { name: "" }])}>Add project</button>
              </fieldset>
            <fieldset className={sectionCard}>
              <legend className={sectionLegend}><span className="inline-flex items-center gap-1.5"><SectionIcon name="skills" />Skills and Languages</span></legend>
              <label className="block space-y-1 text-sm">
                <span>Skills and languages (one per line)</span>
                <textarea className={inputStyle} rows={4} maxLength={6480} value={skills}
                  onChange={(event) => setSkills(event.target.value)} />
              </label>
            </fieldset>
          {preparedReview && !saved && <p className="text-sm text-amber-200">Review the draft here. The live résumé and profile stay unchanged until you save.</p>}
            </fieldset>
        </>
      )}
      </section>
      {ingestionId && !preparedReview && <div className={editorActionBar}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          {onBackToTesting && <button className={`${footerSecondary} ${footerAction}`} type="button" disabled={pending !== null || transitionPending}
            onClick={onBackToTesting}>Back to testing</button>}
          <button className={`${primary} ${footerAction}`} type="submit" disabled={pending !== null || publicPdfApproved === undefined}>
            Save profile
          </button>
        </div>
        {(pending === "publish" || saved) && <div role="status">
          {pending === "publish" && "Publishing profile…"}
          {saved &&
            <span className="text-emerald-300">Portfolio profile approved and saved.</span>}
        </div>}
        {feedback?.action === "publish" && feedback.error && <p role="alert" className="text-red-300">{feedback.error}</p>}
      </div>}
      {ingestionId && preparedReview && <div className={editorActionBar}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          {!saved && <>
            {onBackToTesting && <button className={`${footerSecondary} ${footerAction}`} type="button" disabled={pending !== null || transitionPending}
              onClick={onBackToTesting}>Back to testing</button>}
            <button className={`${primary} ${footerAction}`} type="submit" disabled={pending !== null || !preparedDraftGenerated}>Save profile &amp; publish résumé</button>
          </>}
        </div>
        {(pending === "publish" || (feedback?.action === "publish" && !feedback.error)) && <div role="status">
          {pending === "publish" && "Publishing résumé and profile…"}
          {feedback?.action === "publish" && !feedback.error && <span className="text-emerald-300">Résumé and profile published.</span>}
        </div>}
        {feedback?.action === "publish" && feedback.error && <p role="alert" className="text-red-300">{feedback.error}</p>}
      </div>}
    </form>
  );
}
