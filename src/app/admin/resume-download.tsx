"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { ResumeDownloadState } from "../../lib/resume/download";

export default function ResumeDownload({ active, loadError }: { active: ResumeDownloadState | null | undefined; loadError?: string }) {
  const router = useRouter();
  const [approved, setApproved] = useState(active?.approved ?? false);
  const [savedApproval, setSavedApproval] = useState(active?.approved ?? false);
  const [pending, setPending] = useState(false);
  const [feedback, setFeedback] = useState<{ error?: string } | null>(null);
  const [stale, setStale] = useState(false);

  async function save(nextApproved: boolean) {
    if (!active) return;
    setPending(true);
    setFeedback(null);
    try {
      const response = await fetch("/api/admin/resume/download", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ingestionId: active.activeResumeId, approved: nextApproved }),
      });
      const result = await response.json().catch(() => null);
      if (response.status === 409) setStale(true);
      if (!response.ok || result?.approved !== nextApproved) {
        throw new Error(result?.error ?? (response.status === 401
          ? "Your session expired. Sign in again." : "Could not save download approval. Try again."));
      }
      setApproved(nextApproved);
      setSavedApproval(nextApproved);
      setFeedback({});
      router.refresh();
    } catch (cause) {
      setApproved(savedApproval);
      setFeedback({ error: cause instanceof Error ? cause.message : "Could not save download approval. Try again." });
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="grid gap-x-6 gap-y-4 px-4 py-5 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:px-6" aria-labelledby="resume-download-title">
      <div className="min-w-0 space-y-2">
        <h3 id="resume-download-title" className="font-semibold text-stone-100">Original CV PDF</h3>
        {active === undefined && <p role="alert" className="text-sm text-red-300">{loadError ?? "Could not load CV access approval."}</p>}
        {active === null && <p className="text-sm text-orange-300">Publish a résumé before allowing visitors to view the original CV.</p>}
        {active && <>
          <p className="break-words text-sm text-stone-400">{active.filename}</p>
          <p id="resume-download-warning" className="text-sm leading-6 text-amber-100/80">
            The original PDF may include contact details. Website edits and redactions do not change the file.
          </p>
          {savedApproval && !stale && <a href={`/api/resume/download?ingestionId=${active.activeResumeId}&disposition=inline`}
            target="_blank" rel="noreferrer" className="inline-block text-sm text-amber-200 underline underline-offset-4 hover:text-amber-100 focus-visible:outline-2 focus-visible:outline-amber-200">
            Preview approved CV
          </a>}
          <p className="text-xs text-stone-500">Revoking access stops future views, but cannot remove saved copies.</p>
        </>}
      </div>
      {active && <div className="flex items-center justify-between gap-4 sm:justify-end sm:gap-5">
        <div className="text-right">
          <p className="text-sm text-stone-300">{stale ? "Refresh required" : savedApproval ? "Visible" : "Hidden"}</p>
          <p role="status" className={`text-sm ${pending ? "text-amber-200" : "text-stone-400"}`}>
            {pending ? "Saving…" : feedback && !feedback.error ? "Saved" : ""}
          </p>
          {feedback?.error && <p role="alert" className="max-w-64 text-sm text-red-300">{feedback.error}</p>}
        </div>
        <label htmlFor="public-resume-download" className="flex shrink-0 cursor-pointer items-center">
          <span className="sr-only">Allow visitors to view the original CV PDF</span>
          <input id="public-resume-download" type="checkbox" role="switch" className="peer sr-only"
            checked={approved} disabled={pending || stale} aria-describedby="resume-download-warning"
            onChange={(event) => void save(event.target.checked)} />
          <span aria-hidden="true" className="relative h-7 w-12 rounded-full border border-stone-600 bg-stone-800 transition-colors after:absolute after:left-1 after:top-1 after:size-[18px] after:rounded-full after:bg-stone-300 after:transition-transform peer-checked:border-amber-200 peer-checked:bg-amber-300 peer-checked:after:translate-x-5 peer-checked:after:bg-stone-950 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-amber-200 peer-disabled:cursor-not-allowed peer-disabled:opacity-50" />
        </label>
      </div>}
    </section>
  );
}
