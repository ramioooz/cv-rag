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

type WizardStep = "upload" | "chunks" | "tester" | "profile";

const wizardSteps: { id: WizardStep; label: string }[] = [
  { id: "upload", label: "Upload résumé" },
  { id: "chunks", label: "Review chunks" },
  { id: "tester", label: "Test retrieval" },
  { id: "profile", label: "Review profile" },
];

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

function WizardProgress({ current }: { current: WizardStep }) {
  const currentIndex = wizardSteps.findIndex(({ id }) => id === current);
  return (
    <nav aria-label="Résumé setup progress" className="border-b border-stone-700 pb-4">
      <ol className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {wizardSteps.map(({ id, label }, index) => {
          const complete = index < currentIndex;
          const active = id === current;
          return (
            <li key={id} aria-current={active ? "step" : undefined}
              className={`rounded-lg border px-3 py-2 text-sm ${active
                ? "border-amber-200 bg-stone-800 font-semibold text-amber-200"
                : complete
                  ? "border-stone-600 text-stone-200"
                  : "border-stone-800 text-stone-400"}`}>
              <span className="mr-2 font-mono">{complete ? "✓" : index + 1}</span>{label}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

export default function ResumeEditor({ firstUpload = false }: { firstUpload?: boolean }) {
  const router = useRouter();
  const [firstUploadFlow] = useState(firstUpload);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [pending, setPending] = useState<"upload" | "publish" | "review" | null>(null);
  const [reviewStage, setReviewStage] = useState<PreparedReviewStage>("editing");
  const [wizardStep, setWizardStep] = useState<WizardStep>("upload");
  const [testerVisited, setTesterVisited] = useState(false);
  const [profileVisited, setProfileVisited] = useState(false);
  const [fileChanged, setFileChanged] = useState(false);
  const [wizardDone, setWizardDone] = useState(false);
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
    setTesterVisited(false);
    setProfileVisited(false);
    try {
      const query = new URLSearchParams({ filename: file.name });
      const response = await fetch(`/api/admin/resume/upload?${query}`, {
        method: "POST",
        headers: { "Content-Type": file.type || "application/pdf" },
        body: file,
      });
      setPreview(await checkedJson(response));
      setFileChanged(false);
      if (firstUploadFlow) setWizardStep("chunks");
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

  async function review(action: "approve_chunks" | "go_back" | "approve_test" | "back_to_testing") {
    if (!preview) return;
    setPending("review");
    setReviewError("");
    try {
      const response = await fetch("/api/admin/resume/review", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: action === "go_back" ? "return_to_editing"
            : action === "back_to_testing" ? "return_to_testing" : action,
          ingestionId: preview.ingestionId,
          ...(action === "approve_chunks" && { contents: preview.chunks.map(({ content }) => content) }),
        }),
      });
      await checkedJson(response);
      setReviewStage(nextPreparedReviewStage(reviewStage, action));
      if (action === "approve_chunks") {
        setTesterVisited(true);
        setWizardStep("tester");
      } else if (action === "go_back") {
        setWizardStep("chunks");
      } else if (action === "approve_test") {
        setProfileVisited(true);
        setWizardStep("profile");
      } else {
        setWizardStep("tester");
      }
    } catch (cause) {
      setReviewError(cause instanceof Error ? cause.message : "Could not save the review. Try again.");
    } finally {
      setPending(null);
    }
  }

  function updateChunk(index: number, content: string) {
    if (!preview || preview.chunks[index]?.content === content) return;
    setPreview({
      ...preview,
      chunks: preview.chunks.map((chunk, i) => i === index ? { ...chunk, content } : chunk),
    });
    setReviewError("");
    if (testerVisited || profileVisited) {
      setTesterVisited(false);
      setProfileVisited(false);
    }
  }

  const buttonStyle = "rounded-lg bg-amber-200 px-4 py-2 font-semibold text-stone-950 hover:bg-amber-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-200 disabled:opacity-50";
  const secondaryStyle = "rounded-lg border border-stone-600 px-4 py-2 font-medium hover:border-amber-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-200 disabled:opacity-50";

  return (
    <section className="space-y-4 rounded-xl border border-stone-800 bg-stone-900 p-5 sm:p-6" aria-labelledby="resume-upload-title">
      {firstUploadFlow && wizardDone ? (
        <>
          <h2 id="resume-upload-title" className="text-xl font-semibold text-amber-200">Résumé setup complete</h2>
          <p role="status" className="text-emerald-300">The résumé and portfolio profile are published.</p>
        </>
      ) : (
        <>
          {firstUploadFlow && <WizardProgress current={wizardStep} />}
          <div hidden={firstUploadFlow && wizardStep !== "upload"} className="space-y-4">
            <h2 id="resume-upload-title" className="text-xl font-semibold text-amber-200">Resume upload</h2>
            <form onSubmit={prepare} className="space-y-3">
              <label htmlFor="resume" className="block font-medium">Resume PDF</label>
              <input id="resume" name="resume" type="file" accept=".pdf,application/pdf" required
                disabled={pending !== null} onChange={() => setFileChanged(true)}
                className="block w-full min-w-0 rounded-lg text-sm text-stone-300 file:mr-3 file:rounded-lg file:border file:border-stone-600 file:bg-stone-950 file:px-3 file:py-2 file:font-medium file:text-stone-100 hover:file:border-amber-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-200 disabled:opacity-50" />
              <p className="text-sm text-stone-300">Up to 4 MiB and 25 pages. Use a PDF with selectable text.</p>
              <div className="flex flex-wrap justify-end gap-3">
                <button className={buttonStyle} disabled={pending !== null}>{firstUploadFlow ? "Prepare chunks" : "Prepare preview"}</button>
                {firstUploadFlow && preview && !fileChanged && (
                  <button type="button" className={secondaryStyle} disabled={pending !== null}
                    onClick={() => setWizardStep("chunks")}>Continue to chunk review</button>
                )}
              </div>
              {firstUploadFlow && preview && fileChanged && <p className="text-sm text-amber-200">Prepare the selected PDF before continuing.</p>}
              {prepareError && <p role="alert" className="text-red-300">{prepareError}</p>}
            </form>
            {pending === "upload" && <p role="status">Preparing preview…</p>}
            {published !== null && <p role="status">Resume published with {published} {published === 1 ? "chunk" : "chunks"}.</p>}
          </div>
          {firstUploadFlow && preview && (
            <>
              <section hidden={wizardStep !== "chunks"} aria-labelledby="resume-preview-title" className="space-y-3 border-t border-stone-700 pt-4">
                <h2 id="resume-preview-title" className="text-xl font-semibold text-amber-200">Review chunks</h2>
                <p>Review the chunks and remove any remaining private information before approving them for testing.</p>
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
                      <textarea id={`chunk-${index}`} rows={5}
                        className="mt-2 block w-full rounded-lg border border-stone-600 bg-stone-950 px-3 py-2 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-200"
                        value={content}
                        disabled={pending !== null || !canEditPreparedChunks(reviewStage)}
                        onChange={(event) => updateChunk(index, event.currentTarget.value)} />
                    </li>
                  ))}
                </ol>
                {reviewError && <p role="alert" className="text-red-300">{reviewError}</p>}
                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-stone-700 pt-4">
                  <button type="button" className={secondaryStyle} disabled={pending !== null}
                    onClick={() => setWizardStep("upload")}>Back to upload</button>
                  <button type="button" className={buttonStyle} disabled={pending !== null || preview.chunks.some(({ content }) => !content.trim())}
                    onClick={() => void review("approve_chunks")}>Approve chunks &amp; continue</button>
                </div>
              </section>
              {testerVisited && (
                <div hidden={wizardStep !== "tester"} className="border-t border-stone-700 pt-4">
                  <TestChat previewId={preview.ingestionId} transitionPending={pending === "review"}
                    transitionError={reviewError}
                    onGoBack={() => void review("go_back")} onApprove={() => void review("approve_test")} />
                </div>
              )}
              {profileVisited && (
                <div hidden={wizardStep !== "profile"} className="border-t border-stone-700 pt-4">
                  <ProfileEditor active={null} preparedIngestionId={preview.ingestionId}
                    transitionPending={pending === "review"}
                    onBackToTesting={() => void review("back_to_testing")}
                    onComplete={() => setWizardDone(true)} />
                  {reviewError && <p role="alert" className="mt-3 text-red-300">{reviewError}</p>}
                </div>
              )}
            </>
          )}
          {!firstUploadFlow && preview && (
            <section aria-labelledby="resume-preview-title" className="space-y-3 border-t border-stone-700 pt-4">
              <h3 id="resume-preview-title" className="text-lg font-semibold">
                Preview ({preview.chunks.length} {preview.chunks.length === 1 ? "chunk" : "chunks"})
              </h3>
              <p>Review every chunk and remove any remaining private information before publishing.</p>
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
                    <textarea id={`chunk-${index}`} rows={5}
                      className="mt-2 block w-full rounded-lg border border-stone-600 bg-stone-950 px-3 py-2 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-200"
                      value={content}
                      disabled={pending !== null}
                      onChange={(event) => setPreview({
                        ...preview,
                        chunks: preview.chunks.map((chunk, i) => i === index ? { ...chunk, content: event.currentTarget.value } : chunk),
                      })} />
                  </li>
                ))}
              </ol>
              <button className={buttonStyle} type="button" onClick={publish} disabled={pending !== null || preview.chunks.some(({ content }) => !content.trim())}>
                Approve reviewed text and publish
              </button>
              {pending === "publish" && <p role="status">Publishing resume…</p>}
              {publishError && <p role="alert" className="text-red-300">{publishError}</p>}
            </section>
          )}
          {pending === "review" && <p role="status">Saving review…</p>}
        </>
      )}
    </section>
  );
}
