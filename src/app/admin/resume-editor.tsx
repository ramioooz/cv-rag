"use client";

import { useState, type FormEvent } from "react";

type Preview = {
  ingestionId: string;
  chunks: { content: string; metadata: { section?: string; page: number; slug: string } }[];
};

async function checkedJson(response: Response) {
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) {
    const fallback = response.status === 401
      ? "Your session expired. Sign in again."
      : "The request could not be completed. Try again.";
    throw new Error(typeof data?.error === "string" ? data.error : fallback);
  }
  return data;
}

export default function ResumeEditor() {
  const [preview, setPreview] = useState<Preview | null>(null);
  const [pending, setPending] = useState<"upload" | "publish" | null>(null);
  const [error, setError] = useState("");
  const [published, setPublished] = useState<number | null>(null);

  async function prepare(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const file = new FormData(event.currentTarget).get("resume");
    if (!(file instanceof File) || !file.size) return;
    setPending("upload");
    setError("");
    setPreview(null);
    setPublished(null);
    try {
      const query = new URLSearchParams({ filename: file.name });
      const response = await fetch(`/api/admin/resume/upload?${query}`, {
        method: "POST",
        headers: { "Content-Type": file.type || "application/pdf" },
        body: file,
      });
      setPreview(await checkedJson(response));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not prepare the PDF.");
    } finally {
      setPending(null);
    }
  }

  async function publish() {
    if (!preview) return;
    setPending("publish");
    setError("");
    try {
      const response = await fetch("/api/admin/resume/publish", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ingestionId: preview.ingestionId }),
      });
      const result = await checkedJson(response);
      setPublished(result.chunkCount);
      setPreview(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not confirm publication.");
    } finally {
      setPending(null);
    }
  }

  const buttonStyle = "rounded border px-3 py-2 font-medium disabled:opacity-50";

  return (
    <section className="space-y-4" aria-label="Resume upload and publication">
      <form onSubmit={prepare} className="space-y-3">
        <label htmlFor="resume" className="block font-medium">Resume PDF</label>
        <input id="resume" name="resume" type="file" accept=".pdf,application/pdf" required
          disabled={pending !== null} className="block max-w-full file:mr-3 file:rounded file:border file:px-3 file:py-2" />
        <p className="text-sm">Up to 4 MiB and 25 pages. Use a PDF with selectable text.</p>
        <button className={buttonStyle} disabled={pending !== null}>Prepare preview</button>
      </form>
      {pending && <p role="status">{pending === "upload" ? "Preparing preview…" : "Publishing resume…"}</p>}
      {error && <p role="alert">{error}</p>}
      {published !== null && <p role="status">Resume published with {published} {published === 1 ? "chunk" : "chunks"}.</p>}
      {preview && (
        <section aria-labelledby="resume-preview-title" className="space-y-3">
          <h2 id="resume-preview-title" className="text-xl font-semibold">
            Preview ({preview.chunks.length} {preview.chunks.length === 1 ? "chunk" : "chunks"})
          </h2>
          <p>Review the extracted text before replacing the live resume.</p>
          <ol className="space-y-3">
            {preview.chunks.map(({ content, metadata }, index) => (
              <li key={metadata.slug} className="rounded border p-3">
                <h3 className="font-medium">Chunk {index + 1} · {metadata.section || "Resume"} · Page {metadata.page}</h3>
                <p className="mt-2 whitespace-pre-wrap wrap-anywhere text-sm">{content}</p>
              </li>
            ))}
          </ol>
          <button className={buttonStyle} type="button" onClick={publish} disabled={pending !== null}>
            Publish and replace live resume
          </button>
        </section>
      )}
    </section>
  );
}
