"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import type { ReplacementDraft } from "../../lib/resume/replacement";
import ResumeReplacement from "./resume-replacement";

export default function ResumeEditor({ initial = null, initialError = "" }: { initial?: ReplacementDraft | null; initialError?: string }) {
  const router = useRouter();
  const [replacement, setReplacement] = useState(initial);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState(initialError);
  async function prepare(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const file = new FormData(event.currentTarget).get("resume");
    if (!(file instanceof File) || !file.size) return;
    setPending(true); setError("");
    try {
      const response = await fetch(`/api/admin/resume/upload?${new URLSearchParams({filename: file.name})}`, {
        method: "POST", headers: {"Content-Type": file.type || "application/pdf"}, body: file,
      });
      const result = await response.json().catch(() => null);
      if (!response.ok || !result?.replacement) throw new Error(result?.error ?? (response.status === 401
        ? "Your session expired. Sign in again." : "Could not prepare the PDF. Try again."));
      setReplacement(result.replacement);
      router.replace(`/admin?replacementId=${result.replacement.ingestionId}`, {scroll: false});
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not prepare the PDF."); }
    finally { setPending(false); }
  }
  return <section className="space-y-4 rounded-xl border border-stone-800 bg-stone-900 p-5 sm:p-6" aria-labelledby="resume-upload-title">
    <h2 id="resume-upload-title" className="text-xl font-semibold text-amber-200">Resume upload</h2>
    <form onSubmit={prepare} className="space-y-3">
      <label htmlFor="resume" className="block font-medium">Resume PDF</label>
      <input id="resume" name="resume" type="file" accept=".pdf,application/pdf" required disabled={pending}
        className="block w-full min-w-0 rounded-lg text-sm text-stone-300 file:mr-3 file:rounded-lg file:border file:border-stone-600 file:bg-stone-950 file:px-3 file:py-2 file:font-medium file:text-stone-100 hover:file:border-amber-200" />
      <p className="text-sm text-stone-300">Up to 4 MiB and 25 pages. Use a PDF with selectable text. Preparing a replacement leaves the current portfolio live.</p>
      <button disabled={pending} className="rounded-lg bg-amber-200 px-4 py-2 font-semibold text-stone-950 hover:bg-amber-100 disabled:opacity-50">Prepare chunks</button>
    </form>
    {pending && <p role="status">Preparing preview…</p>}
    {error && <p role="alert" className="text-red-300">{error}</p>}
    {replacement && <ResumeReplacement key={replacement.ingestionId} initial={replacement} onPublished={() => { router.replace("/admin"); router.refresh(); }} />}
  </section>;
}
