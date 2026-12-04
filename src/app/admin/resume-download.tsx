"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import type { ResumeDownloadState } from "../../lib/resume/download";

export default function ResumeDownload({ active, loadError }: { active: ResumeDownloadState | null | undefined; loadError?: string }) {
  const router = useRouter();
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
          ? "Your session expired. Sign in again." : "Could not save download approval. Try again."));
      }
      setSavedApproval(approved);
      setFeedback({});
      router.refresh();
    } catch (cause) {
      setFeedback({ error: cause instanceof Error ? cause.message : "Could not save download approval. Try again." });
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="space-y-4 rounded-lg border border-stone-700 bg-stone-900 p-5 sm:p-6" aria-labelledby="resume-download-title">
      <h3 id="resume-download-title" className="text-lg font-semibold text-amber-200">View original CV</h3>
      {active === undefined && <p role="alert" className="text-red-300">{loadError ?? "Could not load CV access approval."}</p>}
      {active === null && <p className="text-orange-300">Approve and publish a résumé before allowing visitors to view the original CV.</p>}
      {active && <>
        <p className="break-words text-sm text-stone-300">Active PDF: {active.filename}</p>
        <p id="resume-download-warning" className="text-sm text-stone-300">
          Visitors will see the original PDF, including its original contact details and other content.
          Edits and redactions made to the website do not change the file. Enable viewing only if you want to share the entire CV publicly.
        </p>
        <form onSubmit={save} className="space-y-3">
          <label className="inline-flex w-fit max-w-full items-center gap-3 rounded-lg border border-stone-700 px-4 py-3 text-sm" htmlFor="public-resume-download">
            <input id="public-resume-download" type="checkbox" className="size-5 shrink-0 accent-amber-200"
              checked={approved} disabled={pending || stale} aria-describedby="resume-download-warning"
              onChange={(event) => { setApproved(event.target.checked); setFeedback(null); }} />
            Allow visitors to view the original CV PDF
          </label>
          <p className="text-sm text-stone-300">Changes take effect when saved. Publishing a replacement résumé requires fresh approval.</p>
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
        {savedApproval && !stale && <a href={`/api/resume/download?ingestionId=${active.activeResumeId}&disposition=inline`}
          target="_blank" rel="noreferrer" className="inline-block rounded-lg border border-stone-600 px-3 py-2 text-sm hover:border-amber-200 hover:text-amber-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-200">
          View approved CV
        </a>}
        <p className="text-sm text-stone-300">Revoking access stops future views. It cannot remove copies visitors already saved.</p>
      </>}
    </section>
  );
}
