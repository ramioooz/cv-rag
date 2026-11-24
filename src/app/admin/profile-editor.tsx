"use client";

import { useState, type FormEvent } from "react";
import Image from "next/image";
import type { ActivePortfolioProfile, ExperienceDetail, PortfolioDraft, PortfolioProfile } from "../../lib/portfolio/profile";

const inputStyle = "block w-full rounded-lg border border-stone-600 bg-stone-950 px-3 py-2 focus-visible:outline-2 focus-visible:outline-amber-200";
const secondary = "rounded-lg border border-stone-600 px-3 py-2 text-sm hover:border-amber-200 focus-visible:outline-2 focus-visible:outline-amber-200 disabled:opacity-50";
const footerSecondary = "rounded-lg border border-stone-600 px-4 py-2 text-base font-semibold hover:border-amber-200 focus-visible:outline-2 focus-visible:outline-amber-200 disabled:opacity-50";
const primary = "rounded-lg bg-amber-200 px-4 py-2 font-semibold text-stone-950 hover:bg-amber-100 focus-visible:outline-2 focus-visible:outline-amber-200 disabled:opacity-50";
const footerAction = "inline-flex min-h-10 items-center justify-center text-base font-semibold";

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
    throw new Error(result?.error ?? (response.status === 401
      ? "Your session expired. Sign in again." : "The request could not be completed. Try again."));
  }
  return result;
}

export default function ProfileEditor({ active, preparedIngestionId, publicPdfApproved, onBackToTesting, onComplete, transitionPending = false }: {
  active: ActivePortfolioProfile | null;
  preparedIngestionId?: string;
  publicPdfApproved?: boolean;
  onBackToTesting?: () => void;
  onComplete?: () => void;
  transitionPending?: boolean;
}) {
  const preparedReview = Boolean(preparedIngestionId);
  const initial = active?.profile;
  const [draft, setDraft] = useState<PortfolioDraft>(initial ?? { experience: [], projects: [], skills: [] });
  const [skills, setSkills] = useState(initial?.skills.join("\n") ?? "");
  const [contact, setContact] = useState<NonNullable<PortfolioProfile["contact"]>>(initial?.contact ?? {});
  const [contactApproved, setContactApproved] = useState(Boolean(initial?.contact?.email || initial?.contact?.url));
  const [portrait, setPortrait] = useState(initial?.portrait);
  const [portraitEnabled, setPortraitEnabled] = useState(Boolean(initial?.portrait));
  const [pdfApproved, setPdfApproved] = useState(preparedReview ? false : publicPdfApproved ?? false);
  const [savedPdfApproved, setSavedPdfApproved] = useState(preparedReview ? false : publicPdfApproved ?? false);
  const [pending, setPending] = useState<"draft" | "publish" | "image" | null>(null);
  const [preparedDraftGenerated, setPreparedDraftGenerated] = useState(false);
  const [feedback, setFeedback] = useState<{ action: "draft" | "publish" | "image"; error?: string } | null>(null);
  const [saved, setSaved] = useState(false);
  const ingestionId = preparedIngestionId ?? active?.activeResumeId;

  async function uploadPortrait(file: File | undefined) {
    if (!file) return;
    setFeedback(null);
    setPending("image");
    try {
      if (file.size > 4 * 1024 * 1024) throw new Error("Choose an image of at most 4 MiB.");
      const response = await fetch(`/api/admin/profile/image?ingestionId=${ingestionId}`, {
        method: "POST",
        headers: { "Content-Type": file.type || "application/octet-stream" },
        body: file,
      });
      const result = await response.json().catch(() => null);
      if (!response.ok || !result?.portrait) {
        throw new Error(result?.error ?? (response.status === 401
          ? "Your session expired. Sign in again." : "Could not upload the portrait. Try again."));
      }
      setPortrait(result.portrait);
      setSaved(false);
      setFeedback({ action: "image" });
    } catch (cause) {
      setFeedback({ action: "image", error: cause instanceof Error ? cause.message : "Try again." });
    } finally {
      setPending(null);
    }
  }

  async function run(action: "draft" | "publish", extra: object = {}) {
    setFeedback(null);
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
        if (preparedReview) setPreparedDraftGenerated(true);
      } else {
        setSaved(true);
        setSavedPdfApproved(pdfApproved);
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
    if (portraitEnabled && !portrait) {
      setFeedback({ action: "publish", error: "Upload a portrait or turn off the profile photo before publishing." });
      return;
    }
    const approvedContact = contactApproved ? clean(contact) : {};
    void run("publish", {
      profile: {
        ...clean({ name: draft.name, title: draft.title, summary: draft.summary }),
        ...(portraitEnabled && portrait && { portrait }),
        experience: draft.experience.map(({ details, ...role }) => ({
          ...clean(role),
          ...(details && { details: details.map(({ kind, text }) => ({ kind, text: text.trim() })).filter(({ text }) => text) }),
        })),
        projects: draft.projects.map(clean),
        skills: skills.split("\n").map((skill) => skill.trim()).filter(Boolean),
        ...(Object.keys(approvedContact).length > 0 && { contact: approvedContact }),
      },
      contactApproved,
      publicPdfApproved: pdfApproved,
    });
  }

  function updateList<K extends "experience" | "projects">(key: K, items: PortfolioDraft[K]) {
    setDraft((current) => ({ ...current, [key]: items }));
  }

  return (
    <form onSubmit={publish} className="space-y-4">
      <section className="space-y-4 rounded-xl border border-stone-800 bg-stone-900 p-5 sm:p-6" aria-labelledby="profile-title">
      <h2 id="profile-title" className="text-xl font-semibold text-amber-200">Portfolio profile</h2>
      {!active && !preparedReview && <p role="alert">Could not load the profile. Refresh the page and try again.</p>}
      {active?.status === "no_resume" && <p>Approve and publish a resume above to start a profile.</p>}
      {ingestionId && (
        <>
          {!preparedReview && (saved || active?.status === "published") && <p className="text-sm font-medium text-emerald-300">The résumé and portfolio profile are published.</p>}
          <p className="text-sm text-stone-300">{preparedReview
            ? "Generate a draft from the approved chunks, then review and edit the profile fields. This does not publish the résumé or profile."
            : "Generate a draft from the published resume or fill in the fields yourself. Generating a draft replaces the profile fields in this editor."}</p>
          <button className={secondary} type="button" disabled={pending !== null} onClick={() => void run("draft")}>
            {preparedReview ? "Generate draft from approved chunks" : "Generate draft from resume"}
          </button>
          <div role="status">
            {pending === "draft" && "Generating draft…"}
            {feedback?.action === "draft" && !feedback.error && (preparedReview ? "Draft ready. Review and edit each field." : "Draft ready. Review and edit each field before publishing.")}
          </div>
          {feedback?.action === "draft" && feedback.error && <p role="alert" className="text-red-300">{feedback.error}</p>}
          <fieldset disabled={pending !== null || (preparedReview && saved)} className="space-y-5">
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
              <fieldset className="space-y-3 rounded-lg border border-stone-700 p-4">
                <legend className="px-1 font-semibold">View original CV</legend>
                <label className="flex items-start gap-2 text-sm" htmlFor="public-cv-access">
                  <input id="public-cv-access" type="checkbox" className="mt-1 shrink-0" checked={pdfApproved}
                    onChange={(event) => { setPdfApproved(event.target.checked); setSaved(false); setFeedback(null); }} />
                  Allow visitors to view the original CV PDF
                </label>
                <p className="text-sm text-stone-300">
                  The original PDF may contain its original contact details. This choice takes effect when you save the profile.
                </p>
                {!preparedReview && savedPdfApproved && ingestionId && (
                  <a href={`/api/resume/download?ingestionId=${ingestionId}&disposition=inline`} target="_blank" rel="noreferrer"
                    className={secondary}>
                    View approved CV
                  </a>
                )}
                {preparedReview && pdfApproved && <p className="text-sm text-stone-300">Visitors can view this PDF after the replacement is published.</p>}
                {!preparedReview && publicPdfApproved === undefined &&
                  <p role="alert" className="text-sm text-red-300">Could not load the current CV access preference. Refresh before saving.</p>}
              </fieldset>
              {!preparedReview && <fieldset className="space-y-3">
                <legend className="font-semibold">Profile photo</legend>
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={portraitEnabled} onChange={(event) => {
                    setPortraitEnabled(event.target.checked);
                    setSaved(false);
                  }} />
                  Include a photo in the public profile
                </label>
                {portraitEnabled && <div className="space-y-3">
                  {portrait && <Image src={`/api/admin/profile/image?path=${encodeURIComponent(portrait)}`}
                    alt="Selected profile portrait" width={192} height={192} unoptimized
                    className="aspect-square w-48 rounded-xl border border-stone-700 object-cover" />}
                  <label className="block space-y-2 text-sm">
                    <span>{portrait ? "Replace photo" : "Upload photo"}</span>
                    <input type="file" accept="image/jpeg,image/png,image/webp" className="block w-full text-stone-300 file:mr-3 file:rounded-lg file:border file:border-stone-600 file:bg-stone-950 file:px-3 file:py-2 file:text-stone-100"
                      onChange={(event) => {
                        void uploadPortrait(event.target.files?.[0]);
                        event.target.value = "";
                      }} />
                  </label>
                  <p className="text-sm text-stone-300">JPEG, PNG, or WebP, up to 4 MiB and 16 megapixels. The photo is displayed in a square. Changes appear after you approve and publish the profile.</p>
                  {portrait && <button type="button" className={secondary} onClick={() => {
                    setPortrait(undefined);
                    setPortraitEnabled(false);
                    setSaved(false);
                    setFeedback(null);
                  }}>Remove photo</button>}
                </div>}
                <div role="status" className="text-sm text-stone-300">
                  {pending === "image" && "Uploading photo…"}
                  {feedback?.action === "image" && !feedback.error && "Photo ready. Approve and publish the profile to display it."}
                </div>
                {feedback?.action === "image" && feedback.error && <p role="alert" className="text-red-300">{feedback.error}</p>}
              </fieldset>}
              <fieldset className="space-y-3">
                <legend className="font-semibold">Experience</legend>
                {draft.experience.map((item, index) => {
                  const details: ExperienceDetail[] = item.details ?? (item.summary ? [{ kind: "paragraph", text: item.summary }] : []);
                  function updateDetails(next: ExperienceDetail[]) {
                    updateList("experience", draft.experience.map((entry, i) =>
                      i === index ? { ...entry, summary: undefined, details: next } : entry));
                  }
                  return (
                    <fieldset key={index} className="space-y-2 rounded-lg border border-stone-700 p-3">
                      <legend className="px-1 text-sm">Role {index + 1}</legend>
                      {experienceFields.map(({ key, ...field }) => <Field key={key} {...field} value={item[key]}
                        onChange={(value) => updateList("experience", draft.experience.map((entry, i) =>
                          index === i ? { ...entry, [key]: value } : entry))} />)}
                      <fieldset className="space-y-3">
                        <legend className="text-sm font-semibold">Experience details</legend>
                        {details.map((detail, detailIndex) => {
                          function updateDetail(next: ExperienceDetail) {
                            updateDetails(details.map((current, i) => i === detailIndex ? next : current));
                          }
                          return (
                            <div key={detailIndex} className="space-y-2 rounded-lg border border-stone-700 p-3">
                              <label className="block space-y-1 text-sm">
                                <span>Format</span>
                                <select className={inputStyle} value={detail.kind} onChange={(event) => {
                                  const kind = event.target.value as ExperienceDetail["kind"];
                                  updateDetail({ ...detail, kind });
                                }}>
                                  <option value="paragraph">Paragraph</option>
                                  <option value="bullet">Bullet</option>
                                  <option value="numbered">Numbered item</option>
                                </select>
                              </label>
                              <label className="block space-y-1 text-sm">
                                <span>Detail {detailIndex + 1}</span>
                                <textarea className={inputStyle} rows={2} maxLength={2000} value={detail.text}
                                  onChange={(event) => updateDetail({ ...detail, text: event.target.value })} />
                              </label>
                              <button type="button" className={secondary} onClick={() => updateDetails(
                                details.filter((_, i) => i !== detailIndex))}>Remove detail</button>
                            </div>
                          );
                      })}
                      <button type="button" className={secondary} disabled={details.length >= 24}
                        onClick={() => updateDetails([...details, { kind: "bullet", text: "" }])}>Add detail</button>
                    </fieldset>
                    <button type="button" className={secondary} onClick={() => updateList("experience",
                      draft.experience.filter((_, i) => i !== index))}>Remove role</button>
                  </fieldset>
                  );
                })}
                <button type="button" className={secondary} disabled={draft.experience.length >= 30}
                  onClick={() => updateList("experience", [...draft.experience, { role: "" }])}>Add role</button>
              </fieldset>
              <fieldset className="space-y-3">
                <legend className="font-semibold">Projects</legend>
                {draft.projects.map((item, index) => (
                  <fieldset key={index} className="space-y-2 rounded-lg border border-stone-700 p-3">
                    <legend className="px-1 text-sm">Project {index + 1}</legend>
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
              <label className="block space-y-1 text-sm">
                <span>Skills (one per line)</span>
                <textarea className={inputStyle} rows={4} maxLength={6480} value={skills}
                  onChange={(event) => setSkills(event.target.value)} />
              </label>
              {!preparedReview && <fieldset className="space-y-3">
                <legend className="font-semibold">Public contact</legend>
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={contactApproved}
                    onChange={(event) => setContactApproved(event.target.checked)} />
                  Include these contact details in the public profile
                </label>
                {contactApproved && <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Public email" type="email" maxLength={254} value={contact.email}
                    onChange={(email) => setContact({ ...contact, email })} />
                  <Field label="Public contact URL (HTTPS)" type="url" maxLength={2048} value={contact.url}
                    onChange={(url) => setContact({ ...contact, url })} />
                </div>}
              </fieldset>}


          {preparedReview && !saved && <p className="text-sm text-amber-200">Review the draft here. The live résumé and profile stay unchanged until you save.</p>}
            </fieldset>
        </>
      )}
      </section>
      {ingestionId && !preparedReview && <div className="space-y-3 border-t border-stone-700 pt-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {onBackToTesting && <button className={`${footerSecondary} ${footerAction}`} type="button" disabled={pending !== null || transitionPending}
            onClick={onBackToTesting}>Back to testing</button>}
          <button className={`${primary} ${footerAction}`} type="submit" disabled={pending !== null || publicPdfApproved === undefined}>
            Save profile &amp; CV access
          </button>
        </div>
        <div role="status">
          {pending === "publish" && "Publishing profile…"}
          {feedback?.action === "publish" && !feedback.error &&
            <span className="text-emerald-300">Portfolio profile approved and saved.</span>}
        </div>
        {feedback?.action === "publish" && feedback.error && <p role="alert" className="text-red-300">{feedback.error}</p>}
      </div>}
      {ingestionId && preparedReview && <div className="space-y-3 border-t border-stone-700 pt-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {!saved && <>
            {onBackToTesting && <button className={`${footerSecondary} ${footerAction}`} type="button" disabled={pending !== null || transitionPending}
              onClick={onBackToTesting}>Back to testing</button>}
            <button className={`${primary} ${footerAction}`} type="submit" disabled={pending !== null || !preparedDraftGenerated}>Save profile &amp; publish résumé</button>
          </>}
        </div>
        <div role="status">
          {pending === "publish" && "Publishing résumé and profile…"}
          {feedback?.action === "publish" && !feedback.error && <span className="text-emerald-300">Résumé and profile published.</span>}
        </div>
        {feedback?.action === "publish" && feedback.error && <p role="alert" className="text-red-300">{feedback.error}</p>}
      </div>}
    </form>
  );
}
