"use client";

import { useState, type FormEvent } from "react";
import type { PortfolioDraft, PortfolioProfile } from "../../lib/portfolio/profile";
import type { ReplacementDraft, ReplacementProfile, PortraitChoice } from "../../lib/resume/replacement";
import ProfileFields from "./profile-fields";

const primary = "rounded-lg bg-amber-200 px-4 py-2 font-semibold text-stone-950 hover:bg-amber-100 focus-visible:outline-2 focus-visible:outline-amber-200 disabled:opacity-50";
const secondary = "rounded-lg border border-stone-600 px-3 py-2 text-sm hover:border-amber-200 focus-visible:outline-2 focus-visible:outline-amber-200 disabled:opacity-50";
const emptyProfile: ReplacementProfile = { experience: [], projects: [], skills: [] };
async function requestJson(path: string, body?: object | File) {
  const response = await fetch(path, body === undefined ? { cache: "no-store" } : {
    method: "POST", headers: { "Content-Type": body instanceof File ? body.type : "application/json" },
    body: body instanceof File ? body : JSON.stringify(body),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result) throw Object.assign(new Error(result?.error ?? "Could not complete the request. Reload the saved candidate and try again."), { status: response.status });
  return result;
}
function clean(fields: object) {
  return Object.fromEntries(Object.entries(fields).flatMap(([key, value]) => typeof value === "string" && value.trim() ? [[key, value.trim()]] : []));
}
function chatMessage(question: string) { return { role: "user", content: question }; }

export default function ResumeReplacement({ initial, onPublished }: { initial: ReplacementDraft; onPublished?: () => void }) {
  const [saved, setSaved] = useState(initial);
  const [contents, setContents] = useState(initial.chunks.map(chunk => chunk.content));
  const [chunksDirty, setChunksDirty] = useState(false);
  const [profile, setProfile] = useState<ReplacementProfile>(initial.profile ?? emptyProfile);
  const [skills, setSkills] = useState((initial.profile?.skills ?? []).join("\n"));
  const [contact, setContact] = useState(initial.profile?.contact ?? {});
  const [contactApproved, setContactApproved] = useState(initial.contactApproved);
  const [portraitChoice, setPortraitChoice] = useState<PortraitChoice>(initial.portraitChoice);
  const [portraitEnabled, setPortraitEnabled] = useState(initial.portraitChoice.mode !== "none");
  const [downloadApproved, setDownloadApproved] = useState(initial.downloadApproved);
  const [profileDirty, setProfileDirty] = useState(false);
  const [profileVisible, setProfileVisible] = useState(initial.workflowStage === "profile_draft" || initial.workflowStage === "profile_approved");
  const [chatQuestion, setChatQuestion] = useState("");
  const [chatAnswer, setChatAnswer] = useState("");
  const [chatChunks, setChatChunks] = useState<{content:string;metadata:Record<string,unknown>;score:number}[]>([]);
  const [pending, setPending] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [conflict, setConflict] = useState(false);
  const blocked = pending !== null || conflict || saved.status !== "draft";
  const canPublish = saved.workflowStage === "profile_approved" && !profileDirty && !chunksDirty;
  const portrait = portraitChoice.mode === "keep" ? saved.sourcePortrait ?? undefined
    : portraitChoice.mode === "upload" ? portraitChoice.path : undefined;
  const filename = [profile.name?.trim(), profile.title?.trim()].filter(Boolean).join(" - ") || "resume";

  function apply(draft: ReplacementDraft) {
    setSaved(draft); setContents(draft.chunks.map(chunk => chunk.content)); setChunksDirty(false);
    setProfile(draft.profile ?? emptyProfile); setSkills((draft.profile?.skills ?? []).join("\n"));
    setContact(draft.profile?.contact ?? {}); setContactApproved(draft.contactApproved);
    setPortraitChoice(draft.portraitChoice); setPortraitEnabled(draft.portraitChoice.mode !== "none");
    setDownloadApproved(draft.downloadApproved); setProfileDirty(false); setConflict(false);
    setProfileVisible(draft.workflowStage === "profile_draft" || draft.workflowStage === "profile_approved");
  }
  function changedChunks() { setChunksDirty(true); setMessage(""); setError(""); }
  function changedProfile() { setProfileDirty(true); setMessage(""); setError(""); }
  async function run(action: string, work: () => Promise<void>) {
    setPending(action); setError(""); setMessage("");
    try { await work(); }
    catch (cause) {
      if (cause && typeof cause === "object" && "status" in cause && cause.status === 409) setConflict(true);
      setError(cause instanceof Error ? cause.message : "The candidate could not be updated.");
    } finally { setPending(null); }
  }
  async function saveChunks() {
    const result = await requestJson("/api/admin/resume/replacement", {
      action: "saveChunks", ingestionId: saved.ingestionId, expectedRevision: saved.revision, contents,
    });
    apply(result); setMessage("Candidate chunks saved. Test them, then approve this version.");
  }
  async function approveChunks() {
    await run("Approving chunks", async () => {
      if (chunksDirty) throw new Error("Save the chunk edits before approving them.");
      const result = await requestJson("/api/admin/resume/replacement", {
        action: "approveChunks", ingestionId: saved.ingestionId, expectedRevision: saved.revision,
      });
      apply(result); setMessage("Chunks approved. You can now update the profile.");
    });
  }
  async function generateProfile() {
    await run("Generating profile draft", async () => {
      const result = await requestJson("/api/admin/profile", { action: "draft", ingestionId: saved.ingestionId, revision: saved.revision });
      setProfile({ ...result.draft, contact: undefined }); setSkills(result.draft.skills.join("\n"));
      setContact({}); setContactApproved(false); setProfileDirty(true); setProfileVisible(true);
      setMessage("Draft generated from the approved chunks. Review all fields before saving.");
    });
  }
  function candidateProfile(): ReplacementProfile {
    return {
      ...clean({ name: profile.name, title: profile.title, summary: profile.summary }),
      experience: profile.experience.map(({ details, ...role }) => ({ ...clean(role), role: role.role.trim(),
        ...(details && { details: details.map(({ kind, text }) => ({ kind, text: text.trim() })).filter(({ text }) => text) }) })),
      projects: profile.projects.map(item => ({ ...clean(item), name: item.name.trim() })),
      skills: skills.split("\n").map(item => item.trim()).filter(Boolean),
      ...(Object.keys(clean(contact)).length > 0 && { contact: clean(contact) }),
    };
  }
  async function saveProfile() {
    await run("Saving profile", async () => {
      if (portraitEnabled && portraitChoice.mode === "none") throw new Error("Upload a photo or turn off the public photo before saving.");
      const result = await requestJson("/api/admin/resume/replacement", {
        action: "saveProfile", ingestionId: saved.ingestionId, expectedRevision: saved.revision,
        profile: candidateProfile(), contactApproved, portraitChoice, downloadApproved,
      });
      apply(result); setProfileVisible(true); setMessage("Profile review saved. Check it before approving the profile.");
    });
  }
  async function approveProfile() {
    await run("Approving profile", async () => {
      if (profileDirty) throw new Error("Save your profile edits before approving the profile.");
      const result = await requestJson("/api/admin/resume/replacement", {
        action: "approveProfile", ingestionId: saved.ingestionId, expectedRevision: saved.revision,
      });
      apply(result); setProfileVisible(true); setMessage("Profile approved. The complete replacement is ready to publish.");
    });
  }
  async function testCandidate(event: FormEvent) {
    event.preventDefault();
    await run("Testing candidate chat", async () => {
      const result = await requestJson(`/api/admin/resume/candidate-chat?ingestionId=${saved.ingestionId}`, { messages: [chatMessage(chatQuestion)] });
      setChatAnswer(result.answer); setChatChunks(result.chunks); setMessage("Candidate chat used the displayed chunks.");
    });
  }
  async function publish() {
    await run("Publishing replacement", async () => {
      const result = await requestJson("/api/admin/resume/publish", {
        ingestionId: saved.ingestionId, revision: saved.revision, reviewHash: saved.reviewHash,
      });
      if (result.status === "publishing") {
        setSaved({ ...saved, status: "publishing" }); setMessage("Publication is being confirmed. Reload status before another attempt.");
      } else {
        setSaved({ ...saved, status: "published", workflowStage: "published", receipt: result });
        setMessage("The approved CV and profile are now live together."); onPublished?.();
      }
    });
  }
  async function reload() {
    await run("Reloading candidate", async () => {
      apply(await requestJson(`/api/admin/resume/replacement?ingestionId=${saved.ingestionId}`));
      setMessage("Saved candidate loaded. Unsaved edits were discarded.");
    });
  }

  return <section className="space-y-5 border-t border-stone-700 pt-5" aria-labelledby="replacement-title">
    <h3 id="replacement-title" className="text-xl font-semibold text-amber-200">CV replacement</h3>
    <p className="break-words text-sm text-stone-300">Candidate: {saved.filename}. The current portfolio remains live until the final publish.</p>
    {saved.status === "published" ? <p className="text-emerald-300" role="status">This complete replacement is published.</p> : <>
      {(saved.status === "stale" || conflict) && <p className="text-orange-300">The live release or candidate changed. Reload the candidate before continuing.</p>}
      {saved.status === "publishing" && <p className="text-orange-300">Publication is being confirmed. Check status before another attempt.</p>}
      <button className={secondary} type="button" disabled={pending !== null} onClick={() => void reload()}>
        {saved.status === "publishing" ? "Check publication status" : "Reload saved candidate"}
      </button>

      <section className="space-y-4 rounded-lg border border-stone-700 p-4" aria-labelledby="chunks-title">
        <h4 id="chunks-title" className="font-semibold">1. Review and test CV chunks ({contents.length})</h4>
        <div className="space-y-3">
          {contents.map((content, index) => <label key={index} className="block space-y-1 text-sm">
            <span>Chunk {index + 1} · {String(saved.chunks[index]?.metadata.section ?? "Resume")} · Page {String(saved.chunks[index]?.metadata.page ?? "—")}</span>
            <textarea rows={5} required maxLength={16_384} value={content} disabled={blocked}
              className="block w-full rounded-lg border border-stone-600 bg-stone-950 px-3 py-2 focus-visible:outline-2 focus-visible:outline-amber-200"
              onChange={event => { setContents(contents.map((item, i) => i === index ? event.target.value : item)); changedChunks(); }} />
            <button className={secondary} type="button" disabled={blocked || contents.length <= 1}
              onClick={() => { setContents(contents.filter((_, i) => i !== index)); changedChunks(); }}>Remove chunk</button>
          </label>)}
          <button className={secondary} type="button" disabled={blocked || contents.length >= 256}
            onClick={() => { setContents([...contents, ""]); changedChunks(); }}>Add chunk</button>
        </div>
        <p className="text-sm text-stone-300">Check for missing or private details. Saving an edit resets any previous approval.</p>
        <div className="flex flex-wrap gap-3">
          <button className={secondary} type="button" disabled={blocked || !chunksDirty} onClick={() => void run("Saving chunks", saveChunks)}>Save chunks</button>
          {saved.workflowStage === "prepared" && <button className={primary} type="button" disabled={blocked || chunksDirty} onClick={() => void approveChunks()}>Approve chunks</button>}
        </div>
      </section>

      <section className="space-y-3 rounded-lg border border-stone-700 p-4" aria-labelledby="test-candidate-title">
        <h4 id="test-candidate-title" className="font-semibold">Test chat against this CV</h4>
        <p className="text-sm text-stone-300">Testing runs only when you submit a question. It uses the shared chat limits.</p>
        <form className="flex flex-col gap-3 sm:flex-row" onSubmit={testCandidate}>
          <input className="min-w-0 flex-1 rounded-lg border border-stone-600 bg-stone-950 px-3 py-2" value={chatQuestion} maxLength={500} required
            aria-label="Question for candidate CV" onChange={event => setChatQuestion(event.target.value)} />
          <button className={secondary} disabled={blocked || !chatQuestion.trim()}>Test candidate chat</button>
        </form>
        {chatAnswer && <div className="space-y-2 rounded-lg bg-stone-950 p-3" aria-live="polite">
          <p>{chatAnswer}</p><details><summary className="cursor-pointer text-sm text-amber-200">Chunks used ({chatChunks.length})</summary>
            <ul className="mt-2 list-inside list-decimal space-y-2 text-sm text-stone-300">{chatChunks.map((chunk, index) => <li key={index}>{chunk.content}</li>)}</ul>
          </details>
        </div>}
      </section>

      {saved.workflowStage !== "prepared" && <section className="space-y-4 rounded-lg border border-stone-700 p-4" aria-labelledby="profile-review-title">
        <h4 id="profile-review-title" className="font-semibold">2. Update profile</h4>
        {!profileVisible ? <button className={primary} type="button" disabled={blocked} onClick={() => setProfileVisible(true)}>Open profile review</button> : <>
          <div className="flex flex-wrap gap-3">
            <button className={secondary} type="button" disabled={blocked || profileDirty || saved.workflowStage !== "chunks_approved"} onClick={() => void generateProfile()}>Generate draft from approved chunks</button>
          </div>
          <p className="text-sm text-stone-300">Generation is optional. Review every field and save your edits before approval.</p>
          <ProfileFields value={profile as PortfolioDraft} onChange={(value: PortfolioDraft) => { setProfile({ ...value, contact }); changedProfile(); }}
            skills={skills} onSkillsChange={value => { setSkills(value); changedProfile(); }} contact={contact as NonNullable<PortfolioProfile["contact"]>}
            onContactChange={value => { setContact(value); setProfile({ ...profile, contact: value }); changedProfile(); }}
            contactApproved={contactApproved} onContactApprovalChange={value => { setContactApproved(value); changedProfile(); }}
            portrait={portrait} onPortraitChange={value => { setPortraitEnabled(Boolean(value)); setPortraitChoice(value ? { mode: "upload", path: value } : { mode: "none" }); changedProfile(); }}
            portraitEnabled={portraitEnabled} onPortraitEnabledChange={value => { setPortraitEnabled(value); setPortraitChoice(value && saved.sourcePortrait ? { mode: "keep" } : { mode: "none" }); changedProfile(); }}
            onUploadPortrait={file => {
              if (!file) return;
              void run("Uploading profile photo", async () => {
                if (file.size > 4 * 1024 * 1024) throw new Error("Choose an image of at most 4 MiB.");
                const result = await requestJson(`/api/admin/profile/image?ingestionId=${saved.ingestionId}`, file);
                setPortraitEnabled(true); setPortraitChoice({ mode: "upload", path: result.portrait }); changedProfile();
              });
            }} disabled={blocked} />
          <fieldset className="space-y-2" disabled={blocked}>
            <legend className="font-semibold">Original PDF access for this replacement</legend>
            <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={downloadApproved} onChange={event => { setDownloadApproved(event.target.checked); changedProfile(); }} />
              Allow visitors to view and download this original CV PDF</label>
            <p className="text-sm text-stone-300">The PDF includes its original details; website edits do not change the file. PDF filename: {filename}.pdf</p>
          </fieldset>
          <div className="flex flex-wrap gap-3">
            <button className={secondary} type="button" disabled={blocked || !profileDirty} onClick={() => void saveProfile()}>Save profile review</button>
            {["profile_draft", "profile_approved"].includes(saved.workflowStage) && saved.workflowStage !== "profile_approved" &&
              <button className={primary} type="button" disabled={blocked || profileDirty} onClick={() => void approveProfile()}>Approve profile</button>}
          </div>
          {saved.workflowStage === "profile_approved" && <div className="space-y-3 border-t border-stone-700 pt-4">
            <h5 className="font-semibold">3. Publish the complete replacement</h5>
            <p className="text-sm text-stone-300">This publishes the approved chunks, profile, contact choice, photo and original-CV access together.</p>
            <button className={primary} type="button" disabled={blocked || !canPublish} onClick={() => void publish()}>Publish replacement</button>
          </div>}
        </>}
      </section>}
    </>}
    {pending && <p role="status" className="text-orange-300">{pending}…</p>}
    {message && <p role="status" className="text-emerald-300">{message}</p>}
    {error && <p role="alert" className="text-red-300">{error}</p>}
  </section>;
}
