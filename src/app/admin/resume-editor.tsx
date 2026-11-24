"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import TestChat from "./test-chat";
import ProfileEditor from "./profile-editor";
import { canEditPreparedChunks, nextPreparedReviewStage, type PreparedReviewStage } from "../../lib/resume/review-flow";
import type { ActivePortfolioProfile, ActiveResumeChunk } from "../../lib/portfolio/profile";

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

export default function ResumeEditor({ firstUpload = false, active, activeChunks, activeChunksAvailable = true, activeChunksError, publicPdfApproved }: {
  firstUpload?: boolean;
  active: ActivePortfolioProfile;
  activeChunks: ActiveResumeChunk[];
  activeChunksAvailable?: boolean;
  activeChunksError?: string;
  publicPdfApproved?: boolean;
}) {
  const router = useRouter();
  const [firstUploadFlow, setFirstUploadFlow] = useState(firstUpload);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [pending, setPending] = useState<"upload" | "review" | null>(null);
  const [reviewStage, setReviewStage] = useState<PreparedReviewStage>("editing");
  const [wizardStep, setWizardStep] = useState<WizardStep>(active.activeResumeId ? "profile" : "upload");
  const [testerVisited, setTesterVisited] = useState(false);
  const [profileVisited, setProfileVisited] = useState(false);
  const [prepareError, setPrepareError] = useState("");
  const [reviewError, setReviewError] = useState("");
  const [publishedMessage, setPublishedMessage] = useState(false);

  async function prepare(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const file = new FormData(event.currentTarget).get("resume");
    if (!(file instanceof File) || !file.size) return;
    setPending("upload");
    setPrepareError("");
    setReviewError("");
    setPreview(null);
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
      setFirstUploadFlow(true);
      setWizardStep("chunks");
    } catch (cause) {
      setPrepareError(cause instanceof Error ? cause.message : "Could not prepare the PDF.");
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

  const buttonStyle = "rounded-lg bg-amber-200 px-4 py-2 text-base font-semibold text-stone-950 hover:bg-amber-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-200 disabled:opacity-50";
  const secondaryStyle = "rounded-lg border border-stone-600 px-4 py-2 text-base font-semibold hover:border-amber-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-200 disabled:opacity-50";
  const hasActiveResume = Boolean(active.activeResumeId);

  return (
    <section className="space-y-4 rounded-xl border border-stone-800 bg-stone-900 p-5 sm:p-6" aria-labelledby="resume-upload-title">
      <WizardProgress current={wizardStep} />

      <section hidden={wizardStep !== "upload"} aria-labelledby="resume-upload-title" className="space-y-4">
        <h2 id="resume-upload-title" className="text-xl font-semibold text-amber-200">Résumé</h2>
        {hasActiveResume && !firstUploadFlow ? (
          <div className="space-y-3">
            <p>The published résumé is active. The existing profile, chunks, and visitor access remain live until you publish a replacement.</p>
            <button type="button" className={buttonStyle} onClick={() => {
              setFirstUploadFlow(true);
              setWizardStep("upload");
              setPreview(null);
            }}>Start replacement</button>
          </div>
        ) : (
          <form onSubmit={prepare} className="space-y-3">
            <label htmlFor="resume" className="block font-medium">Resume PDF</label>
            <input id="resume" name="resume" type="file" accept=".pdf,application/pdf" required
              disabled={pending !== null}
              className="block w-full min-w-0 rounded-lg text-sm text-stone-300 file:mr-3 file:rounded-lg file:border file:border-stone-600 file:bg-stone-950 file:px-3 file:py-2 file:font-medium file:text-stone-100 hover:file:border-amber-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-200 disabled:opacity-50" />
            <p className="text-sm text-stone-300">Up to 4 MiB and 25 pages. Use a PDF with selectable text.</p>
            <div className="flex flex-wrap justify-between gap-3">
              {hasActiveResume && <button type="button" className={secondaryStyle} disabled={pending !== null}
                onClick={() => { setFirstUploadFlow(false); setWizardStep("profile"); }}>Back to profile</button>}
              <button className={buttonStyle} disabled={pending !== null}>Prepare chunks</button>
            </div>
            {prepareError && <p role="alert" className="text-red-300">{prepareError}</p>}
          </form>
        )}
        {pending === "upload" && <p role="status">Preparing preview…</p>}
      </section>

      <section hidden={wizardStep !== "chunks"} aria-labelledby="resume-chunks-title" className="space-y-3 border-t border-stone-700 pt-4">
        <h2 id="resume-chunks-title" className="text-xl font-semibold text-amber-200">Review chunks</h2>
        {preview && firstUploadFlow ? (
          <>
            <p>Review the chunks and remove any remaining private information before approving them for testing.</p>
            <p className="text-sm text-stone-300">{preview.redactions.length
              ? `Automatically redacted: ${preview.redactions.join(", ")}.`
              : "No recognizable private details were flagged automatically."}</p>
            <ol className="space-y-3">
              {preview.chunks.map(({ content, metadata }, index) => (
                <li key={metadata.slug} className="rounded-lg border border-stone-700 p-3">
                  <label htmlFor={`chunk-${index}`} className="font-medium">Chunk {index + 1} · {metadata.section || "Resume"} · Page {metadata.page}</label>
                  <textarea id={`chunk-${index}`} rows={5}
                    className="mt-2 block w-full rounded-lg border border-stone-600 bg-stone-950 px-3 py-2 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-200"
                    value={content} disabled={pending !== null || !canEditPreparedChunks(reviewStage)}
                    onChange={(event) => updateChunk(index, event.currentTarget.value)} />
                </li>
              ))}
            </ol>
            {reviewStage === "editing" && <div className="flex items-center justify-between gap-3 border-t border-stone-700 pt-4">
              <button type="button" className={secondaryStyle} disabled={pending !== null}
                onClick={() => setWizardStep("upload")}>Back to upload</button>
              <button type="button" className={buttonStyle} disabled={pending !== null || preview.chunks.some(({ content }) => !content.trim())}
                onClick={() => void review("approve_chunks")}>Approve chunks &amp; continue</button>
            </div>}
            {reviewError && <p role="alert" className="text-red-300">{reviewError}</p>}
          </>
        ) : hasActiveResume && !firstUploadFlow ? (
          <>
            <p className="text-sm text-stone-300">Published chunks are read-only here. Start a replacement to edit them.</p>
            {!activeChunksAvailable && <p role="alert" className="text-red-300">{activeChunksError ?? "Could not load the published chunks."}</p>}
            <ol className="space-y-3">
              {activeChunks.map(({ content, metadata }, index) => (
                <li key={metadata.slug} className="rounded-lg border border-stone-700 p-3">
                  <h3 className="font-medium">Chunk {index + 1} · {metadata.section || "Resume"} · Page {metadata.page}</h3>
                  <pre className="mt-2 whitespace-pre-wrap wrap-anywhere text-sm">{content}</pre>
                </li>
              ))}
            </ol>
            <div className="flex items-center justify-between gap-3 border-t border-stone-700 pt-4">
              <button type="button" className={secondaryStyle} onClick={() => setWizardStep("upload")}>Back to résumé</button>
              <button type="button" className={buttonStyle} onClick={() => setWizardStep("tester")}>Continue to testing</button>
            </div>
          </>
        ) : <p>Prepare a résumé first to review its chunks.</p>}
      </section>

      <section hidden={wizardStep !== "tester"} aria-labelledby="test-step-title" className="border-t border-stone-700 pt-4">
        <h2 id="test-step-title" className="sr-only">Test retrieval</h2>
        {preview && firstUploadFlow && testerVisited ? (
          <TestChat previewId={preview.ingestionId} transitionPending={pending === "review"}
            transitionError={reviewError} onGoBack={() => void review("go_back")}
            onApprove={() => void review("approve_test")} />
        ) : hasActiveResume && !firstUploadFlow ? (
          <>
            <TestChat />
            <div className="mt-4 flex items-center justify-between gap-3 border-t border-stone-700 pt-4">
              <button type="button" className={secondaryStyle} onClick={() => setWizardStep("chunks")}>Back to chunks</button>
              <button type="button" className={buttonStyle} onClick={() => setWizardStep("profile")}>Continue to profile</button>
            </div>
          </>
        ) : <p>Approve the reviewed chunks to test this résumé.</p>}
      </section>

      <section hidden={wizardStep !== "profile"} aria-labelledby="profile-step-title" className="border-t border-stone-700 pt-4">
        <h2 id="profile-step-title" className="sr-only">Review profile</h2>
        {preview && firstUploadFlow && profileVisited ? (
          <ProfileEditor active={null} preparedIngestionId={preview.ingestionId} publicPdfApproved={false}
            transitionPending={pending === "review"} onBackToTesting={() => void review("back_to_testing")}
            onComplete={() => {
              setPublishedMessage(true);
              setPreview(null);
              setFirstUploadFlow(false);
              setWizardStep("profile");
              router.refresh();
            }} />
        ) : hasActiveResume && !firstUploadFlow ? (
          <ProfileEditor key={`${active.activeResumeId}:${publicPdfApproved ?? "unknown"}`} active={active} publicPdfApproved={publicPdfApproved}
            onBackToTesting={() => setWizardStep("tester")} onComplete={() => router.refresh()} />
        ) : <p>Complete chunk review and testing before editing the profile.</p>}
        {publishedMessage && <p role="status" className="mt-3 text-emerald-300">The résumé and portfolio profile are published.</p>}
        {reviewError && <p role="alert" className="mt-3 text-red-300">{reviewError}</p>}
      </section>

      {pending === "review" && <p role="status">Saving review…</p>}
    </section>
  );
}
