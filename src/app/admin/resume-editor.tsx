"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";

type Preview = {
  ingestionId: string;
  redactions: string[];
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
  const router = useRouter();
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
      router.refresh();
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
        body: JSON.stringify({
          ingestionId: preview.ingestionId,
          contents: preview.chunks.map(({ content }) => content),
        }),
      });
      const result = await checkedJson(response);
      setPublished(result.chunkCount);
      setPreview(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not confirm publication.");
    } finally {
      router.refresh();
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
          <p>Review every chunk and remove any remaining private information before publishing.</p>
          <p className="text-sm">
            {preview.redactions.length
              ? `Automatically redacted: ${preview.redactions.join(", ")}.`
              : "No recognizable private details were flagged automatically."}
          </p>
          <ol className="space-y-3">
            {preview.chunks.map(({ content, metadata }, index) => (
              <li key={metadata.slug} className="rounded border p-3">
                <label htmlFor={`chunk-${index}`} className="font-medium">
                  Chunk {index + 1} · {metadata.section || "Resume"} · Page {metadata.page}
                </label>
                <textarea
                  id={`chunk-${index}`}
                  rows={5}
                  className="mt-2 block w-full rounded border p-2 text-sm"
                  value={content}
                  disabled={pending !== null}
                  onChange={(event) => {
                    const content = event.currentTarget.value;
                    setPreview({
                      ...preview,
                      chunks: preview.chunks.map((chunk, i) => i === index ? { ...chunk, content } : chunk),
                    });
                  }}
                />
              </li>
            ))}
          </ol>
          <button className={buttonStyle} type="button" onClick={publish} disabled={pending !== null || preview.chunks.some(({ content }) => !content.trim())}>
            Approve reviewed text and publish
          </button>
        </section>
      )}
    </section>
  );
}
