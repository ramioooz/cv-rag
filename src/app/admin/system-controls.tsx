"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";

const confirmationPhrase = "Confirm";

export default function SystemControls() {
  const router = useRouter();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [confirmation, setConfirmation] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [completed, setCompleted] = useState(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (dialogOpen && !dialog.open) dialog.showModal();
    if (!dialogOpen && dialog.open) dialog.close();
  }, [dialogOpen]);

  async function resetPortfolio() {
    setPending(true);
    setError("");
    try {
      const response = await fetch("/api/admin/reset", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirmation }),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok || !data || typeof data !== "object") {
        throw new Error(typeof data?.error === "string" ? data.error : "Could not reset the portfolio data. Try again.");
      }
      setDialogOpen(false);
      setConfirmation("");
      setCompleted(true);
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not reset the portfolio data. Try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <section aria-labelledby="system-controls-title" className="space-y-3 rounded-xl border border-stone-800 bg-stone-900 p-5 sm:p-6">
      <h2 id="system-controls-title" className="text-xl font-semibold text-amber-200">System-wide controls</h2>
      <div className="flex flex-col gap-4 rounded-lg border border-red-900/70 bg-stone-950 p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-2">
          <h3 className="font-semibold text-red-300">Danger zone</h3>
          <p className="max-w-3xl text-sm text-stone-200">
            Reset all résumé and profile data to start over. This permanently deletes the uploaded résumé PDF,
            prepared chunks and embeddings, profile drafts, published profile, and ingestion history.
          </p>
          <p className="text-sm font-medium text-red-300">This cannot be undone. Shared rate limits and provider usage protections stay in place.</p>
        </div>
        <button type="button" disabled={pending} onClick={() => { setError(""); setDialogOpen(true); }}
          className="shrink-0 rounded-lg border border-red-400 px-4 py-2 font-semibold text-red-300 hover:bg-red-950 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-300 disabled:opacity-50">
          Reset portfolio data…
        </button>
      </div>

      {completed && <p role="status" className="text-emerald-300">All résumé and profile data has been reset. You can start again by uploading a résumé.</p>}
      {error && !dialogOpen && <p role="alert" className="text-red-300">{error}</p>}

      {dialogOpen && (
        <dialog ref={dialogRef} aria-labelledby="reset-confirm-title" onCancel={(event) => {
          event.preventDefault();
          if (!pending) setDialogOpen(false);
        }}
          className="m-auto w-[calc(100%-2rem)] max-w-xl rounded-xl border border-stone-600 bg-stone-900 p-0 text-stone-100 shadow-2xl backdrop:bg-stone-950/80">
          <div className="space-y-4 p-5 sm:p-6">
            <h3 id="reset-confirm-title" className="text-xl font-semibold text-amber-200">Reset all portfolio data?</h3>
            <p>This permanently deletes the résumé PDF files, prepared chunks and embeddings, profile drafts, the published profile, and ingestion history.</p>
            <p className="font-semibold text-red-300">This cannot be undone.</p>
            <label htmlFor="reset-confirmation" className="block">
              <span className="mb-1 block">Type <strong>{confirmationPhrase}</strong> to confirm.</span>
              <input id="reset-confirmation" autoFocus value={confirmation} disabled={pending}
                onChange={(event) => setConfirmation(event.target.value)}
                className="w-full rounded-lg border border-stone-600 bg-stone-950 px-3 py-2 font-mono focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-200 disabled:opacity-50" />
            </label>
            {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
            <div className="flex flex-wrap justify-end gap-3">
              <button type="button" disabled={pending} onClick={() => { setDialogOpen(false); setConfirmation(""); setError(""); }}
                className="rounded-lg border border-stone-600 px-4 py-2 font-medium hover:border-amber-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-200 disabled:opacity-50">
                Cancel
              </button>
              <button type="button" disabled={pending || confirmation.trim().toLowerCase() !== confirmationPhrase.toLowerCase()} onClick={() => void resetPortfolio()}
                className="rounded-lg bg-red-700 px-4 py-2 font-semibold text-white hover:bg-red-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-300 disabled:opacity-50">
                {pending ? "Resetting…" : "Delete all data"}
              </button>
            </div>
          </div>
        </dialog>
      )}
    </section>
  );
}
