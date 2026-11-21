"use client";

import { useState, type FormEvent } from "react";
import ProfileFields from "./profile-fields";
import type { ActivePortfolioProfile, PortfolioDraft, PortfolioProfile } from "../../lib/portfolio/profile";

const secondary = "rounded-lg border border-stone-600 px-3 py-2 text-sm hover:border-amber-200 focus-visible:outline-2 focus-visible:outline-amber-200 disabled:opacity-50";
const primary = "rounded-lg bg-amber-200 px-4 py-2 font-semibold text-stone-950 hover:bg-amber-100 focus-visible:outline-2 focus-visible:outline-amber-200 disabled:opacity-50";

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

export default function ProfileEditor({ active }: { active: ActivePortfolioProfile | null }) {
  const initial = active?.profile;
  const [draft, setDraft] = useState<PortfolioDraft>(initial ?? { experience: [], projects: [], skills: [] });
  const [skills, setSkills] = useState(initial?.skills.join("\n") ?? "");
  const [contact, setContact] = useState<NonNullable<PortfolioProfile["contact"]>>(initial?.contact ?? {});
  const [contactApproved, setContactApproved] = useState(Boolean(initial?.contact?.email || initial?.contact?.url));
  const [portrait, setPortrait] = useState(initial?.portrait);
  const [portraitEnabled, setPortraitEnabled] = useState(Boolean(initial?.portrait));
  const [pending, setPending] = useState<"draft" | "publish" | "image" | null>(null);
  const [feedback, setFeedback] = useState<{ action: "draft" | "publish" | "image"; error?: string } | null>(null);
  const [saved, setSaved] = useState(false);
  const ingestionId = active?.activeResumeId;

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
      const result = await requestAction({ action, ingestionId, ...extra });
      if (action === "draft") {
        const generated: PortfolioDraft = result.draft;
        setDraft(generated);
        setSkills(generated.skills.join("\n"));
      } else {
        setSaved(true);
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
    });
  }

  return (
    <section className="space-y-4 rounded-xl border border-stone-800 bg-stone-900 p-5 sm:p-6" aria-labelledby="profile-title">
      <h2 id="profile-title" className="text-xl font-semibold text-amber-200">Current live portfolio profile</h2>
      {!active && <p role="alert">Could not load the profile. Refresh the page and try again.</p>}
      {active?.status === "no_resume" && <p>Approve and publish a resume above to start a profile.</p>}
      {ingestionId && (
        <>
          {(saved || active.status === "published") && <p className="text-sm font-medium text-emerald-300">Profile status: Published</p>}
          <p className="text-sm text-stone-300">These controls edit the current live profile independently. Generate a draft from the published resume or fill in the fields yourself. Generating a draft replaces the profile fields in this editor.</p>
          <button className={secondary} type="button" disabled={pending !== null} onClick={() => void run("draft")}>
            Generate draft from resume
          </button>
          <div role="status">
            {pending === "draft" && "Generating draft…"}
            {feedback?.action === "draft" && !feedback.error && "Draft ready. Review and edit each field before publishing."}
          </div>
          {feedback?.action === "draft" && feedback.error && <p role="alert" className="text-red-300">{feedback.error}</p>}
          <form onSubmit={publish}>
            <fieldset disabled={pending !== null} className="space-y-5">
              <ProfileFields value={draft} onChange={setDraft} skills={skills} onSkillsChange={setSkills}
                contact={contact} onContactChange={setContact} contactApproved={contactApproved} onContactApprovalChange={setContactApproved}
                portrait={portrait} onPortraitChange={setPortrait} portraitEnabled={portraitEnabled} onPortraitEnabledChange={setPortraitEnabled}
                onUploadPortrait={(file) => void uploadPortrait(file)} disabled={pending !== null} />
              <div role="status" className="text-sm text-stone-300">
                {pending === "image" && "Uploading photo…"}
                {feedback?.action === "image" && !feedback.error && "Photo ready. Approve and publish the profile to display it."}
              </div>
              {feedback?.action === "image" && feedback.error && <p role="alert" className="text-red-300">{feedback.error}</p>}
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                <button className={primary} type="submit">Approve and publish profile</button>
                <div role="status">
                  {pending === "publish" && "Publishing profile…"}
                  {feedback?.action === "publish" && !feedback.error &&
                    <span className="text-emerald-300">Portfolio profile approved and saved.</span>}
                </div>
              </div>
              {feedback?.action === "publish" && feedback.error && <p role="alert" className="text-red-300">{feedback.error}</p>}
            </fieldset>
          </form>
        </>
      )}
    </section>
  );
}
