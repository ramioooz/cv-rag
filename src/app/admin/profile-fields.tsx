"use client";
import Image from "next/image";
import type { PortfolioDraft, PortfolioProfile, ExperienceDetail } from "../../lib/portfolio/profile";
const inputStyle = "block w-full rounded-lg border border-stone-600 bg-stone-950 px-3 py-2 focus-visible:outline-2 focus-visible:outline-amber-200";
const secondary = "rounded-lg border border-stone-600 px-3 py-2 text-sm hover:border-amber-200 focus-visible:outline-2 focus-visible:outline-amber-200 disabled:opacity-50";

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

type Props = {
  value: PortfolioDraft; onChange: (value: PortfolioDraft) => void;
  skills: string; onSkillsChange: (value: string) => void;
  contact: NonNullable<PortfolioProfile["contact"]>; onContactChange: (value: NonNullable<PortfolioProfile["contact"]>) => void;
  contactApproved: boolean; onContactApprovalChange: (value: boolean) => void;
  portrait?: string; onPortraitChange: (value: string | undefined) => void;
  portraitEnabled: boolean; onPortraitEnabledChange: (value: boolean) => void;
  onUploadPortrait: (file: File | undefined) => void; disabled?: boolean;
};
export default function ProfileFields({ value: draft, onChange, skills, onSkillsChange, contact, onContactChange,
  contactApproved, onContactApprovalChange, portrait, onPortraitChange, portraitEnabled,
  onPortraitEnabledChange, onUploadPortrait, disabled }: Props) {
  function updateList<K extends "experience" | "projects">(key: K, items: PortfolioDraft[K]) {
    onChange({ ...draft, [key]: items });
  }
  return <fieldset disabled={disabled} className="space-y-5">
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Name" required maxLength={120} value={draft.name}
                  onChange={(name) => onChange({ ...draft, name })} />
                <Field label="Professional title" maxLength={160} value={draft.title}
                  onChange={(title) => onChange({ ...draft, title })} />
              </div>
              <label className="block space-y-1 text-sm">
                <span>Introduction</span>
                <textarea className={inputStyle} rows={3} maxLength={2000} value={draft.summary ?? ""}
                  onChange={(event) => onChange({ ...draft, summary: event.target.value })} />
              </label>
              <fieldset className="space-y-3">
                <legend className="font-semibold">Profile photo</legend>
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={portraitEnabled} onChange={(event) => {
                    onPortraitEnabledChange(event.target.checked);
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
                        void onUploadPortrait(event.target.files?.[0]);
                        event.target.value = "";
                      }} />
                  </label>
                  <p className="text-sm text-stone-300">JPEG, PNG, or WebP, up to 4 MiB and 16 megapixels. The photo is displayed in a square. Changes appear after you approve and publish the profile.</p>
                  {portrait && <button type="button" className={secondary} onClick={() => {
                    onPortraitChange(undefined);
                    onPortraitEnabledChange(false);
                  }}>Remove photo</button>}
                </div>}
              </fieldset>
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
                  onChange={(event) => onSkillsChange(event.target.value)} />
              </label>
              <fieldset className="space-y-3">
                <legend className="font-semibold">Public contact</legend>
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={contactApproved}
                    onChange={(event) => onContactApprovalChange(event.target.checked)} />
                  Include these contact details in the public profile
                </label>
                {contactApproved && <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Public email" type="email" maxLength={254} value={contact.email}
                    onChange={(email) => onContactChange({ ...contact, email })} />
                  <Field label="Public contact URL (HTTPS)" type="url" maxLength={2048} value={contact.url}
                    onChange={(url) => onContactChange({ ...contact, url })} />
                </div>}
              </fieldset>
  </fieldset>;
}
