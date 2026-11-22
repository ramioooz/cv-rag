"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import TestChat from "./test-chat";
import ProfileEditor from "./profile-editor";
import { canEditPreparedChunks, nextPreparedReviewStage, type PreparedReviewStage } from "../../lib/resume/review-flow";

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

export default function ResumeEditor({ firstUpload = false }: { firstUpload?: boolean }) {
  const router = useRouter();
  const [preview, setPreview] = useState<Preview | null>(null);
  const [pending, setPending] = useState<"upload" | "publish" | "review" | null>(null);
  const [reviewStage, setReviewStage] = useState<PreparedReviewStage>("editing");
  const [prepareError, setPrepareError] = useState("");
  const [publishError, setPublishError] = useState("");
  const [reviewError, setReviewError] = useState("");
  const [published, setPublished] = useState<number | null>(null);

  async function prepare(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const file = new FormData(event.currentTarget).get("resume");
    if (!(file instanceof File) || !file.size) return;
    setPending("upload");
    setPrepareError("");
    setPublishError("");
    setReviewError("");
    setPreview(null);
    setPublished(null);
    setReviewStage("editing");
    try {
      const query = new URLSearchParams({ filename: file.name });
      const response = await fetch(`/api/admin/resume/upload?${query}`, {
        method: "POST",
        headers: { "Content-Type": file.type || "application/pdf" },
        body: file,
      });
      setPreview(await checkedJson(response));
    } catch (cause) {
      setPrepareError(cause instanceof Error ? cause.message : "Could not prepare the PDF.");
    } finally {
      router.refresh();
      setPending(null);
    }
  }

  async function publish() {
    if (!preview) return;
    setPending("publish");
    setPublishError("");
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
      setPublishError(cause instanceof Error ? cause.message : "Could not confirm publication.");
    } finally {
      router.refresh();
      setPending(null);
    }
  }

  async function review(action: "approve_chunks" | "go_back" | "approve_test") {
    if (!preview) return;
    setPending("review");
    setReviewError("");
    try {
      const response = await fetch("/api/admin/resume/review", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: action === "go_back" ? "return_to_editing" : action === "approve_test" ? "approve_test" : "approve_chunks",
          ingestionId: preview.ingestionId,
          ...(action === "approve_chunks" && { contents: preview.chunks.map(({ content }) => content) }),
        }),
      });
      await checkedJson(response);
      setReviewStage(nextPreparedReviewStage(reviewStage, action));
    } catch (cause) {
      setReviewError(cause instanceof Error ? cause.message : "Could not save the review. Try again.");
    } finally {
      setPending(null);
    }
  }

  const buttonStyle = "rounded-lg bg-amber-200 px-4 py-2 font-semibold text-stone-950 hover:bg-amber-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-200 disabled:opacity-50";

  return (
    <section className="space-y-4 rounded-xl border border-stone-800 bg-stone-900 p-5 sm:p-6" aria-labelledby="resume-upload-title">
      <h2 id="resume-upload-title" className="text-xl font-semibold text-amber-200">Resume upload</h2>
      <form onSubmit={prepare} className="space-y-3">
        <label htmlFor="resume" className="block font-medium">Resume PDF</label>
        <input id="resume" name="resume" type="file" accept=".pdf,application/pdf" required
          disabled={pending !== null} className="block w-full min-w-0 rounded-lg text-sm text-stone-300 file:mr-3 file:rounded-lg file:border file:border-stone-600 file:bg-stone-950 file:px-3 file:py-2 file:font-medium file:text-stone-100 hover:file:border-amber-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-200 disabled:opacity-50" />
        <p className="text-sm text-stone-300">Up to 4 MiB and 25 pages. Use a PDF with selectable text.</p>
        <button className={buttonStyle} disabled={pending !== null}>Prepare preview</button>
        {prepareError && <p role="alert" className="text-red-300">{prepareError}</p>}
      </form>
      {pending === "upload" && <p role="status">Preparing preview…</p>}
      {pending === "review" && <p role="status">Saving review…</p>}
      {published !== null && <p role="status">Resume published with {published} {published === 1 ? "chunk" : "chunks"}.</p>}
      {preview && (
        <section aria-labelledby="resume-preview-title" className="space-y-3 border-t border-stone-700 pt-4">
          <h3 id="resume-preview-title" className="text-lg font-semibold">
            Preview ({preview.chunks.length} {preview.chunks.length === 1 ? "chunk" : "chunks"})
          </h3>
          <p>{firstUpload ? "Review the chunks and remove any remaining private information before approving them for testing." : "Review every chunk and remove any remaining private information before publishing."}</p>
          <p className="text-sm text-stone-300">
            {preview.redactions.length
              ? `Automatically redacted: ${preview.redactions.join(", ")}.`
              : "No recognizable private details were flagged automatically."}
          </p>
          <ol className="space-y-3">
            {preview.chunks.map(({ content, metadata }, index) => (
              <li key={metadata.slug} className="rounded-lg border border-stone-700 p-3">
                <label htmlFor={`chunk-${index}`} className="font-medium">
                  Chunk {index + 1} · {metadata.section || "Resume"} · Page {metadata.page}
                </label>
                <textarea
                  id={`chunk-${index}`}
                  rows={5}
                  className="mt-2 block w-full rounded-lg border border-stone-600 bg-stone-950 px-3 py-2 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-200"
                  value={content}
                  disabled={pending !== null || (firstUpload && !canEditPreparedChunks(reviewStage))}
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
          {firstUpload ? (
            reviewStage === "editing" ? (
              <button className={buttonStyle} type="button" onClick={() => void review("approve_chunks")}
                disabled={pending !== null || preview.chunks.some(({ content }) => !content.trim())}>
                Approve and open tester
              </button>
            ) : reviewStage === "testing" ? (
              <TestChat previewId={preview.ingestionId} transitionPending={pending === "review"}
                onGoBack={() => void review("go_back")} onApprove={() => void review("approve_test")} />
            ) : (
              <ProfileEditor active={null} preparedIngestionId={preview.ingestionId} />
            )
          ) : (
            <button className={buttonStyle} type="button" onClick={publish} disabled={pending !== null || preview.chunks.some(({ content }) => !content.trim())}>
              Approve reviewed text and publish
            </button>
          )}
          {pending === "publish" && <p role="status">Publishing resume…</p>}
          {publishError && <p role="alert" className="text-red-300">{publishError}</p>}
          {reviewError && <p role="alert" className="text-red-300">{reviewError}</p>}
        </section>
      )}
    </section>
  );
}
