"use client";

import { useState, type FormEvent } from "react";
import type { ResumeDownloadState } from "../../lib/resume/download";

export default function ResumeDownload({ active }: { active: ResumeDownloadState | null | undefined }) {
  const [approved, setApproved] = useState(active?.approved ?? false);
  const [savedApproval, setSavedApproval] = useState(active?.approved ?? false);
  const [pending, setPending] = useState(false);
  const [feedback, setFeedback] = useState<{ error?: string } | null>(null);
  const [stale, setStale] = useState(false);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!active) return;
    setPending(true);
    setFeedback(null);
    try {
      const response = await fetch("/api/admin/resume/download", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ingestionId: active.activeResumeId, approved }),
      });
      const result = await response.json().catch(() => null);
      if (response.status === 409) setStale(true);
      if (!response.ok || result?.approved !== approved) {
        throw new Error(result?.error ?? (response.status === 401
          ? "Your session expired. Sign in again." : "Could not save CV access approval. Try again."));
      }
      setSavedApproval(approved);
      setFeedback({});
    } catch (cause) {
      setFeedback({ error: cause instanceof Error ? cause.message : "Could not save CV access approval. Try again." });
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="space-y-4 rounded-xl border border-stone-800 bg-stone-900 p-5 sm:p-6" aria-labelledby="resume-download-title">
      <h2 id="resume-download-title" className="text-xl font-semibold text-amber-200">View original CV</h2>
      {active === undefined && <p role="alert" className="text-red-300">Could not load download approval. Refresh the page and try again.</p>}
      {active === null && <p className="text-orange-300">Approve and publish a resume before allowing public downloads.</p>}
      {active && <>
        <p className="break-words text-sm text-stone-300">Active PDF: {active.filename}</p>
        <p id="resume-download-warning" className="text-sm text-stone-300">
          Visitors will receive the original PDF, including its original contact details and other content.
          Edits and redactions made to the website do not change the PDF. Only enable downloads if you want to share the entire file publicly.
        </p>
        <form onSubmit={save} className="space-y-3">
          <label className="flex items-start gap-2 text-sm" htmlFor="public-resume-download">
            <input id="public-resume-download" type="checkbox" className="mt-1 shrink-0"
              checked={approved} disabled={pending || stale} aria-describedby="resume-download-warning"
              onChange={(event) => { setApproved(event.target.checked); setFeedback(null); }} />
            Allow visitors to view and download my original CV PDF
          </label>
          <p className="text-sm text-stone-300">Changes take effect when saved. For a replacement CV, review its original-PDF approval in the complete replacement review before publishing.</p>
          <button type="submit" disabled={pending || stale || approved === savedApproval}
            className="rounded-lg bg-amber-200 px-4 py-2 font-semibold text-stone-950 hover:bg-amber-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-200 disabled:opacity-50">
            Save CV access preference
          </button>
          <div role="status" className={`text-sm ${pending ? "text-orange-300" : "text-emerald-300"}`}>
            {pending ? "Saving CV access preference…" : feedback && !feedback.error ? "CV access preference saved." : null}
          </div>
          {feedback?.error && <p role="alert" className="text-sm text-red-300">{feedback.error}</p>}
        </form>
        <p className={`text-sm ${savedApproval && !stale ? "text-emerald-300" : "text-orange-300"}`}>
          Public CV access: <strong>{stale ? "Refresh required" : savedApproval ? "Enabled" : "Disabled"}</strong>
        </p>
        {savedApproval && !stale && <a href={`/api/resume/download?ingestionId=${active.activeResumeId}`} target="_blank" rel="noopener noreferrer"
          className="inline-block rounded-lg border border-stone-600 px-3 py-2 text-sm hover:border-amber-200 hover:text-amber-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-200">
          View approved CV
        </a>}
        <p className="text-sm text-stone-300">Revoking consent stops future downloads. It cannot remove copies that visitors already downloaded.</p>
      </>}
    </section>
  );
}
