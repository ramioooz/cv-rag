"use client";

import { useState, type FormEvent } from "react";
import type { ReplacementDraft, ReplacementEdit, ReplacementProfile, PortraitChoice } from "../../lib/resume/replacement";
import ProfileFields from "./profile-fields";

const primary = "rounded-lg bg-amber-200 px-4 py-2 font-semibold text-stone-950 hover:bg-amber-100 focus-visible:outline-2 focus-visible:outline-amber-200 disabled:opacity-50";
const secondary = "rounded-lg border border-stone-600 px-3 py-2 text-sm hover:border-amber-200 focus-visible:outline-2 focus-visible:outline-amber-200 disabled:opacity-50";
async function requestJson(path: string, body?: object | File) {
  const response = await fetch(path, body === undefined ? { cache: "no-store" } : {
    method: "POST", headers: { "Content-Type": body instanceof File ? body.type : "application/json" },
    body: body instanceof File ? body : JSON.stringify(body),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result) throw Object.assign(new Error(result?.error ?? (response.status === 401
    ? "Your session expired. Sign in again." : "Could not complete the request. Check replacement status before trying again.")), { status: response.status });
  return result;
}
function clean(fields: object) {
  return Object.fromEntries(Object.entries(fields).flatMap(([key, value]) =>
    typeof value === "string" && value.trim() ? [[key, value.trim()]] : []));
}

export default function ResumeReplacement({ initial, onPublished }: { initial: ReplacementDraft; onPublished?: () => void }) {
  const [saved, setSaved] = useState(initial);
  const [profile, setProfile] = useState(initial.profile);
  const [skills, setSkills] = useState(initial.profile.skills.join("\n"));
  const [contact, setContact] = useState(initial.profile.contact ?? {});
  const [contactApproved, setContactApproved] = useState(initial.contactApproved);
  const [portraitChoice, setPortraitChoice] = useState<PortraitChoice>(initial.portraitChoice);
  const [portraitEnabled, setPortraitEnabled] = useState(initial.portraitChoice.mode !== "none");
  const [downloadApproved, setDownloadApproved] = useState(initial.downloadApproved);
  const [contents, setContents] = useState(initial.chunks.map(chunk => chunk.content));
  const [dirty, setDirty] = useState(false);
  const [pending, setPending] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [conflict, setConflict] = useState(false);
  const blocked = pending !== null || conflict || saved.status !== "draft";
  const portrait = portraitChoice.mode === "keep" ? saved.sourcePortrait ?? undefined
    : portraitChoice.mode === "upload" ? portraitChoice.path : undefined;

  function changed() { setDirty(true); setMessage(""); setError(""); }
  function apply(draft: ReplacementDraft) {
    setSaved(draft); setProfile(draft.profile); setSkills(draft.profile.skills.join("\n"));
    setContact(draft.profile.contact ?? {}); setContactApproved(draft.contactApproved);
    setPortraitChoice(draft.portraitChoice); setPortraitEnabled(draft.portraitChoice.mode !== "none"); setDownloadApproved(draft.downloadApproved);
    setContents(draft.chunks.map(chunk => chunk.content)); setDirty(false); setConflict(false);
  }
  async function run(action: string, work: () => Promise<void>) {
    setPending(action); setError(""); setMessage("");
    try { await work(); }
    catch (cause) {
      if (cause && typeof cause === "object" && "status" in cause && cause.status === 409) setConflict(true);
      setError(cause instanceof Error ? cause.message : "The replacement could not be updated.");
    } finally { setPending(null); }
  }
  async function save(event: FormEvent) {
    event.preventDefault();
    await run("Saving review", async () => {
      if (portraitEnabled && portraitChoice.mode === "none") throw new Error("Upload a photo or turn off the public photo before saving.");
      const reviewed: ReplacementProfile = {
        ...clean({ name: profile.name, title: profile.title, summary: profile.summary }),
        experience: profile.experience.map(({ details, ...role }) => ({ ...clean(role), role: role.role.trim(),
          ...(details && { details: details.map(({ kind, text }) => ({ kind, text: text.trim() })).filter(({ text }) => text) }) })),
        projects: profile.projects.map(item => ({ ...clean(item), name: item.name.trim() })),
        skills: skills.split("\n").map(item => item.trim()).filter(Boolean),
        ...(Object.keys(clean(contact)).length > 0 && { contact: clean(contact) }),
      };
      const edit: ReplacementEdit = { expectedRevision: saved.revision, contents, profile: reviewed,
        contactApproved, portraitChoice, downloadApproved };
      const result = await requestJson("/api/admin/resume/replacement", { ingestionId: saved.ingestionId, ...edit });
      apply(result);
      setMessage("Replacement review saved. Review all choices below, then approve publication.");
    });
  }
  async function publish() {
    if (blocked || dirty || saved.revision < 1) return;
    await run("Publishing replacement", async () => {
      try {
        const result = await requestJson("/api/admin/resume/publish", {
          ingestionId: saved.ingestionId, revision: saved.revision, reviewHash: saved.reviewHash,
        });
        if (result.status === "publishing") {
          setSaved({ ...saved, status: "publishing" });
          setMessage("Publication is in progress. Check status before trying again.");
        } else {
          setSaved({ ...saved, status: "published", receipt: result });
          setMessage(result.isCurrent ? "Complete replacement published successfully." : "This replacement was published previously and has since been replaced.");
          onPublished?.();
        }
      } catch (cause) {
        if (cause && typeof cause === "object" && "status" in cause && Number(cause.status) >= 500 && cause.status !== 502) {
          setSaved({ ...saved, status: "publishing" });
        }
        throw cause;
      }
    });
  }
  async function reload() {
    await run("Checking saved review", async () => {
      apply(await requestJson(`/api/admin/resume/replacement?ingestionId=${saved.ingestionId}`));
      setMessage("Saved review loaded. Unsaved changes were discarded.");
    });
  }
  const filename = [profile.name?.trim(), profile.title?.trim()].filter(Boolean).join(" - ") || "resume";
  return (
    <section className="space-y-4 border-t border-stone-700 pt-5" aria-labelledby="replacement-title">
      <h3 id="replacement-title" className="text-xl font-semibold text-amber-200">Review complete CV replacement</h3>
      <p className="break-words text-sm text-stone-300">Candidate: {saved.filename}. The current published portfolio stays live until the complete replacement is approved.</p>
      {saved.status === "published" ? <p className="text-emerald-300" role="status">
        {saved.receipt?.isCurrent ? "This complete replacement is published." : "This replacement was published previously and has since been replaced."}
      </p> : <>
        {(saved.status === "stale" || conflict) && <p className="text-orange-300">The review or current live settings changed. Reload the saved review; if it is stale, prepare the PDF again.</p>}
        {saved.status === "publishing" && <p className="text-orange-300">Publication is in progress or its outcome is being confirmed. Check status before another attempt.</p>}
        <button className={secondary} type="button" disabled={pending !== null} onClick={() => void reload()}>
          {saved.status === "publishing" ? "Check publication status" : "Reload saved review"}
        </button>
        <form onSubmit={save} className="space-y-5">
          <fieldset disabled={blocked} className="space-y-5">
            <fieldset className="space-y-3">
              <legend className="font-semibold">Reviewed CV text ({contents.length} chunks)</legend>
              {contents.map((content, index) => <label key={index} className="block space-y-1 text-sm">
                <span>Chunk {index + 1} · {String(saved.chunks[index]?.metadata.section ?? "Resume")} · Page {String(saved.chunks[index]?.metadata.page ?? "—")}</span>
                <textarea rows={5} required maxLength={16_384} value={content}
                  className="block w-full rounded-lg border border-stone-600 bg-stone-950 px-3 py-2 focus-visible:outline-2 focus-visible:outline-amber-200"
                  onChange={event => { setContents(contents.map((item, i) => i === index ? event.target.value : item)); changed(); }} />
              </label>)}
              <p className="text-sm text-stone-300">Remove remaining private details from the text before saving.</p>
            </fieldset>
            <button className={secondary} type="button" disabled={dirty} onClick={() => void run("Generating optional profile draft", async () => {
              const result = await requestJson("/api/admin/profile", { action: "draft", ingestionId: saved.ingestionId, revision: saved.revision });
              setProfile(result.draft); setSkills(result.draft.skills.join("\n")); changed();
              setMessage("Generated fields are unsaved. Review them before saving. Contact and photo choices are unchanged.");
            })}>Generate optional profile draft</button>
            <p className="text-sm text-stone-300">Generation is optional. Save edited CV text first, or fill in the profile manually.</p>
            <ProfileFields value={profile} onChange={value => { setProfile(value); changed(); }}
              skills={skills} onSkillsChange={value => { setSkills(value); changed(); }}
              contact={contact} onContactChange={value => { setContact(value); changed(); }}
              contactApproved={contactApproved} onContactApprovalChange={value => { setContactApproved(value); changed(); }}
              portrait={portrait} onPortraitChange={value => { setPortraitEnabled(Boolean(value)); setPortraitChoice(value ? {mode: "upload", path: value} : {mode: "none"}); changed(); }}
              portraitEnabled={portraitEnabled} onPortraitEnabledChange={value => {
                setPortraitEnabled(value); setPortraitChoice(value && saved.sourcePortrait ? {mode: "keep"} : {mode: "none"}); changed();
              }}
              onUploadPortrait={file => {
                if (!file) return;
                void run("Uploading candidate photo", async () => {
                  if (file.size > 4 * 1024 * 1024) throw new Error("Choose an image of at most 4 MiB.");
                  const result = await requestJson(`/api/admin/profile/image?ingestionId=${saved.ingestionId}`, file);
                  setPortraitEnabled(true); setPortraitChoice({mode: "upload", path: result.portrait}); changed();
                });
              }} disabled={blocked} />
            {saved.sourcePortrait && <button type="button" className={secondary} onClick={() => { setPortraitEnabled(true); setPortraitChoice({mode: "keep"}); changed(); }}>Keep existing photo</button>}
            <p className="text-sm text-stone-300">Photo choice: {portraitChoice.mode === "keep" ? "Keep existing photo" : portraitChoice.mode === "upload" ? "Use uploaded photo" : "No public photo"}.</p>
            <fieldset className="space-y-2">
              <legend className="font-semibold">Original PDF access</legend>
              <label className="flex items-start gap-2 text-sm" htmlFor="replacement-pdf-consent">
                <input id="replacement-pdf-consent" type="checkbox" checked={downloadApproved} onChange={event => {setDownloadApproved(event.target.checked); changed();}} />
                Allow visitors to view and download this original CV PDF
              </label>
              <p className="text-sm text-stone-300">The original PDF includes its original contact details and other content. Website edits and redactions do not change the file.</p>
              <p className="break-words text-sm text-stone-300">PDF filename: {filename}.pdf</p>
            </fieldset>
            <p className={dirty || saved.revision < 1 ? "text-orange-300" : "text-emerald-300"}>{dirty || saved.revision < 1 ? "Review has unsaved changes." : "Review saved. Ready for approval."}</p>
            <button className={primary} type="submit" disabled={!dirty && saved.revision > 0}>Save replacement review</button>
          </fieldset>
        </form>
        <button className={primary} type="button" disabled={blocked || dirty || saved.revision < 1} onClick={() => void publish()}>Approve and publish replacement</button>
      </>}
      {pending && <p role="status" className="text-orange-300">{pending}…</p>}
      {message && <p role="status" className="text-emerald-300">{message}</p>}
      {error && <p role="alert" className="text-red-300">{error}</p>}
    </section>
  );
}
