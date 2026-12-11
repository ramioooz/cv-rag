"use client";

import { useLayoutEffect, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import TestChat from "./test-chat";
import ProfileEditor from "./profile-editor";
import { canEditPreparedChunks, nextPreparedReviewStage, type PreparedReviewStage } from "../../lib/resume/review-flow";
import type { ActivePortfolioProfile, ActiveResumeChunk } from "../../lib/portfolio/profile";
import type { EmbeddingConfiguration } from "../../lib/ai/provider-registry";

type Preview = {
  ingestionId: string;
  redactions: string[];
  piiRedactionEnabled: boolean;
  chunks: { content: string; metadata: { section?: string; page: number; slug: string } }[];
};
type StagedResume = { ingestionId: string; filename: string };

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

function uploadPdf(file: File, onProgress: (percent: number | null, processing: boolean) => void): Promise<Response> {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    const query = new URLSearchParams({ filename: file.name });
    request.open("POST", `/api/admin/resume/upload?${query}`);
    request.setRequestHeader("Content-Type", file.type || "application/pdf");
    request.upload.onprogress = (event) => onProgress(event.lengthComputable && event.total > 0
      ? Math.min(100, Math.floor(event.loaded * 100 / event.total)) : null, false);
    request.upload.onload = () => onProgress(100, true);
    request.onload = () => resolve(new Response(request.responseText, { status: request.status }));
    request.onerror = () => reject(new Error("Could not upload the PDF. Check your connection and try again."));
    request.onabort = () => reject(new Error("The upload was cancelled. Try again."));
    request.send(file);
  });
}

function WizardProgress({ current }: { current: WizardStep }) {
  const currentIndex = wizardSteps.findIndex(({ id }) => id === current);
  return (
    <nav aria-label="Résumé setup progress" className="border-b border-stone-700 pb-4">
      <ol className="flex flex-wrap items-center gap-x-3 gap-y-2 sm:flex-nowrap sm:gap-x-4">
        {wizardSteps.map(({ id, label }, index) => {
          const complete = index < currentIndex;
          const active = id === current;
          return (
            <li key={id} aria-current={active ? "step" : undefined} className={`flex min-w-0 items-center gap-2 ${index < wizardSteps.length - 1 ? "flex-1" : "flex-none"}`}>
              <span className={`grid size-8 shrink-0 place-items-center rounded-full border text-sm ${active
                ? "border-amber-200 bg-amber-200 font-semibold text-stone-950"
                : complete ? "border-amber-200 text-amber-200" : "border-stone-600 text-stone-400"}`}>
                {complete ? "✓" : index + 1}
              </span>
              <span className={`truncate text-sm ${active ? "font-semibold text-amber-200" : complete ? "text-stone-200" : "text-stone-400"}`}>{label}</span>
              {index < wizardSteps.length - 1 && <span aria-hidden="true" className="hidden h-px min-w-3 flex-1 bg-stone-600 sm:block" />}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

export default function ResumeEditor({ firstUpload = false, active, embeddingConfiguration, chatConfiguration, chatModelLabel, activePiiRedactionEnabled = true, activeChunks, activeChunksAvailable = true, activeChunksError, activeResumeFilename, activeResumeStoragePath, publicPdfApproved }: {
  firstUpload?: boolean;
  active: ActivePortfolioProfile;
  embeddingConfiguration: EmbeddingConfiguration;
  chatConfiguration: { provider: string; model: string };
  chatModelLabel: string;
  activePiiRedactionEnabled?: boolean;
  activeChunks: ActiveResumeChunk[];
  activeChunksAvailable?: boolean;
  activeChunksError?: string;
  activeResumeFilename?: string;
  activeResumeStoragePath?: string;
  publicPdfApproved?: boolean;
}) {
  const router = useRouter();
  const [firstUploadFlow, setFirstUploadFlow] = useState(firstUpload);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [stagedResume, setStagedResume] = useState<StagedResume | null>(null);
  const [selectedResumeFile, setSelectedResumeFile] = useState<File | null>(null);
  const [pending, setPending] = useState<"upload" | "review" | null>(null);
  const [uploadProgress, setUploadProgress] = useState<{ percent: number | null; processing: boolean } | null>(null);
  const [reviewStage, setReviewStage] = useState<PreparedReviewStage>("editing");
  const [wizardStep, setWizardStep] = useState<WizardStep>(active.activeResumeId ? "profile" : "upload");
  const [testerVisited, setTesterVisited] = useState(false);
  const [profileVisited, setProfileVisited] = useState(false);
  const [prepareError, setPrepareError] = useState("");
  const [reviewError, setReviewError] = useState("");
  const [publishedMessage, setPublishedMessage] = useState(false);
  const previousActiveResumeId = useRef(active.activeResumeId);
  const previousEmbeddingConfiguration = useRef(embeddingConfiguration);

  useLayoutEffect(() => {
    const previous = previousEmbeddingConfiguration.current;
    previousEmbeddingConfiguration.current = embeddingConfiguration;
    if (previous.provider === embeddingConfiguration.provider && previous.model === embeddingConfiguration.model
      && previous.dimensions === embeddingConfiguration.dimensions) return;
    setWizardStep("upload");
    setPreview(null);
    setReviewStage("editing");
    setTesterVisited(false);
    setProfileVisited(false);
    setReviewError("");
    setPublishedMessage(false);
  }, [embeddingConfiguration]);

  useLayoutEffect(() => {
    const previousActiveResumeIdValue = previousActiveResumeId.current;
    previousActiveResumeId.current = active.activeResumeId;
    if (!previousActiveResumeIdValue || active.activeResumeId) return;

    setWizardStep("upload");
    setFirstUploadFlow(true);
    setPreview(null);
    setStagedResume(null);
    setSelectedResumeFile(null);
    setReviewStage("editing");
    setTesterVisited(false);
    setProfileVisited(false);
    setPrepareError("");
    setReviewError("");
    setPublishedMessage(false);
  }, [active.activeResumeId]);

  async function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const file = new FormData(form).get("resume");
    if (!(file instanceof File) || !file.size) return;
    setPending("upload");
    setUploadProgress({ percent: null, processing: false });
    setPublishedMessage(false);
    setPrepareError("");
    setReviewError("");
    try {
      const response = await uploadPdf(file, (percent, processing) => setUploadProgress({ percent, processing }));
      const staged = await checkedJson(response);
      setStagedResume({ ingestionId: staged.ingestionId, filename: staged.filename });
      setSelectedResumeFile(null);
      form.reset();
      setPrepareError("");
      setFirstUploadFlow(true);
    } catch (cause) {
      setPrepareError(cause instanceof Error ? cause.message : "Could not upload the PDF.");
    } finally {
      setUploadProgress(null);
      setPending(null);
    }
  }

  async function prepareChunks() {
    const storagePath = !stagedResume ? activeResumeStoragePath : undefined;
    if (!stagedResume && !storagePath) return;
    setPending("upload"); setPrepareError(""); setReviewError(""); setPreview(null);
    setPublishedMessage(false);
    setReviewStage("editing"); setTesterVisited(false); setProfileVisited(false);
    try {
      const response = await fetch("/api/admin/resume/prepare", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(stagedResume ? { ingestionId: stagedResume.ingestionId } : { storagePath }),
      });
      setPreview(await checkedJson(response));
      setFirstUploadFlow(true);
      setWizardStep("chunks");
    } catch (cause) {
      setPrepareError(cause instanceof Error ? cause.message : "Could not prepare chunks.");
    } finally { router.refresh(); setPending(null); }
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
  const isFirstUploadFlow = firstUploadFlow && !(publishedMessage && preview && active.activeResumeId === preview.ingestionId);

  return (
    <section className="flex flex-col gap-4 rounded-xl border border-stone-700 bg-stone-950 p-5 sm:p-6" aria-labelledby="resume-upload-title">
      <WizardProgress current={wizardStep} />

      <section hidden={wizardStep !== "upload"} aria-labelledby="resume-upload-title" className="flex flex-col gap-4">
        <h2 id="resume-upload-title" className="text-xl font-semibold text-amber-200">Résumé</h2>
        <div className="flex flex-col gap-5">
          {hasActiveResume && <section className="space-y-3 rounded-xl border border-stone-700 bg-stone-900 p-4 sm:p-5" aria-label="Active résumé">
            <h3 className="flex items-center gap-3 font-semibold text-amber-200">
              <svg aria-hidden="true" viewBox="0 0 24 24" className="size-6 shrink-0 text-amber-300" fill="none" stroke="currentColor" strokeWidth="1.8"><circle cx="12" cy="12" r="9" /><path d="M12 10.5v6" strokeLinecap="round" /><circle cx="12" cy="7.5" r=".8" fill="currentColor" stroke="none" /></svg>
              An active résumé is already published
            </h3>
            <div className="flex min-w-0 items-center gap-3 rounded-xl border border-stone-700 bg-stone-950/70 px-4 py-3">
              <svg aria-hidden="true" viewBox="0 0 32 36" className="size-9 shrink-0" fill="none">
                <g transform="translate(-2.4 0) scale(1.15 1)">
                <path d="M5 1.5h14l8 8v23A2.5 2.5 0 0 1 24.5 35h-19A2.5 2.5 0 0 1 3 32.5v-28A3 3 0 0 1 5 1.5Z" fill="#d9433a" stroke="#8f2824" strokeWidth="1.5" />
                <path d="M19 2v6.5a1.5 1.5 0 0 0 1.5 1.5H27L19 2Z" fill="#fee2e2" stroke="#8f2824" strokeWidth="1.2" />
                <text x="5" y="25" fill="#fff7ed" fontFamily="sans-serif" fontSize="8" fontWeight="700">PDF</text>
                </g>
              </svg>
              <span className="min-w-0 flex-1 truncate text-base text-stone-100">{activeResumeFilename ?? "Published résumé"}</span>
              <span className="shrink-0 rounded-full border border-emerald-500/40 bg-emerald-950/60 px-3 py-1 text-sm font-medium text-emerald-300">Published</span>
            </div>
            <p className="text-sm text-stone-300">Your current profile and résumé stay live until you publish a replacement.</p>
          </section>}
          <form onSubmit={upload} className="space-y-3 rounded-lg border border-stone-700 bg-stone-900 p-4">
            <h3 className="flex items-center gap-2 font-semibold text-amber-200">
              <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5 text-amber-200" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M12 16V4m0 0L7.5 8.5M12 4l4.5 4.5M5 14v5h14v-5" /></svg>
              {hasActiveResume ? "Upload or replace CV" : "Upload CV"}
            </h3>
            <p className="text-sm text-stone-300">The uploaded CV replaces the current CV only after publication.</p>
            <label htmlFor="resume" className="block font-medium">Resume PDF</label>
            <p className="text-sm text-stone-300">Up to 4 MiB and 25 pages. Use a PDF with selectable text.</p>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <input id="resume" name="resume" type="file" accept=".pdf,application/pdf" required
                disabled={pending !== null}
                onChange={(event) => setSelectedResumeFile(event.currentTarget.files?.[0] ?? null)}
                className="min-w-0 flex-1 text-sm text-stone-300 file:mr-3 file:rounded-lg file:border file:border-stone-600 file:bg-stone-950 file:px-4 file:py-2 file:text-base file:font-semibold file:text-stone-100 hover:file:border-amber-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-200 disabled:opacity-50" />
              <button className={buttonStyle} disabled={pending !== null || !selectedResumeFile}>{uploadProgress ? "Uploading…" : "Upload CV"}</button>
            </div>
            {uploadProgress && <div className="space-y-2" role="status" aria-live="polite">
              <div className="flex justify-between gap-3 text-sm text-stone-200">
                <span>{uploadProgress.processing ? "Processing CV…" : "Uploading CV…"}</span>
                {uploadProgress.percent !== null && <span>{uploadProgress.percent}%</span>}
              </div>
              <progress aria-label="CV upload progress" max={100} {...(uploadProgress.percent !== null ? { value: uploadProgress.percent } : {})}
                className="h-2 w-full overflow-hidden rounded-full accent-amber-200" />
              <p className="text-sm text-stone-400">{uploadProgress.processing ? "Please wait while your CV is processed." : "Please wait while your file uploads."}</p>
            </div>}
          </form>
          <section className="space-y-3 rounded-lg border border-stone-700 bg-stone-900 p-4">
            <h3 className="flex items-center gap-2 font-semibold text-amber-200">
              <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5 text-amber-200" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="m12 3 9 5-9 5-9-5 9-5Zm-9 9 9 5 9-5M3 16l9 5 9-5" /></svg>
              Prepare chunks
            </h3>
            <p className="text-sm text-stone-300">{stagedResume ? `Ready to prepare chunks from ${stagedResume.filename}.` : hasActiveResume ? "Prepare new chunks from the active CV or upload a replacement first." : "Upload a CV above to enable chunk preparation."}</p>
            <p className="text-sm text-stone-400">The PDF text is split by recognized sections and dated entries. Long entries are divided into chunks of up to 400 words, with 20 words of overlap. The number of chunks depends on the résumé’s content. No embedding request is made at this step.</p>
          </section>
        </div>
        <div className="flex flex-col gap-3 border-t border-stone-700 pt-3">
          {prepareError && <p role="alert" className="text-red-300">{prepareError}</p>}
          <div className="flex justify-end">
            <button type="button" className={buttonStyle} disabled={pending !== null || (!stagedResume && !activeResumeStoragePath)} onClick={() => void prepareChunks()}>
              Prepare chunks
            </button>
          </div>
        </div>
      </section>

      <section hidden={wizardStep !== "chunks"} aria-labelledby="resume-chunks-title" className="flex flex-col gap-4">
        {preview && isFirstUploadFlow ? (
          <>
            <div className="space-y-3 rounded-xl border border-stone-700 bg-stone-900 p-4 sm:p-5">
              <h2 id="resume-chunks-title" className="text-xl font-semibold text-amber-200">Review chunks</h2>
              <p>Review the chunks and remove any remaining private information before approving them for testing.</p>
              <p className="text-sm text-stone-300">{preview.redactions.length
                ? `Automatically redacted: ${preview.redactions.join(", ")}.`
                : "No recognizable private details were flagged automatically."}</p>
              <div className="flex items-center gap-3 rounded-lg border border-stone-700 bg-stone-950/70 p-3">
                <span aria-hidden="true" className="grid size-10 shrink-0 place-items-center rounded-lg border border-amber-200/20 bg-amber-200/[0.07] text-amber-200">
                  <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="m12 3 9 5-9 5-9-5 9-5Z"/><path d="m3 12 9 5 9-5M3 16l9 5 9-5"/></svg>
                </span>
                <div>
                  <p className="font-semibold text-amber-200">{preview.chunks.length} chunks prepared</p>
                  <p className="text-sm text-stone-400">The count reflects this résumé’s sections and text length.</p>
                </div>
              </div>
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
            </div>
            {reviewStage === "editing" && <section aria-label="Embedding settings for prepared chunks" className="space-y-3 rounded-xl border border-stone-700 bg-stone-900 p-4 sm:p-5">
              <div className="flex flex-wrap items-center gap-4">
                <div className="min-w-32 flex-1">
                  <p className="text-sm font-medium text-stone-400">Prepared chunks</p>
                  <p className="text-lg font-semibold text-stone-100">{preview.chunks.length} chunks</p>
                </div>
                <div className="min-w-0 flex-[2] border-l border-stone-700 pl-4">
                  <p className="text-sm font-medium text-stone-400">Embedding model</p>
                  <p className="font-medium text-stone-100">{embeddingConfiguration.provider} · {embeddingConfiguration.model} · {embeddingConfiguration.dimensions} dimensions</p>
                </div>
                <Link href="/admin/provider-settings" className="rounded-lg border border-stone-600 px-4 py-2 text-sm font-medium hover:border-amber-200 hover:text-amber-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-200">Change</Link>
              </div>
              <p className="border-t border-stone-700 pt-3 text-sm text-stone-300">These chunks will be embedded with this model when approved.</p>
            </section>}
            {reviewStage === "editing" && <div className="flex items-center justify-between gap-3 border-t border-stone-700 pt-4">
              <button type="button" className={secondaryStyle} disabled={pending !== null}
                onClick={() => setWizardStep("upload")}>Back to upload</button>
              <button type="button" className={buttonStyle} disabled={pending !== null || preview.chunks.some(({ content }) => !content.trim())}
                onClick={() => void review("approve_chunks")}>Approve chunks &amp; continue</button>
            </div>}
            {reviewError && <p role="alert" className="text-red-300">{reviewError}</p>}
          </>
        ) : hasActiveResume && !isFirstUploadFlow ? (
          <>
            <div className="space-y-3 rounded-xl border border-stone-700 bg-stone-900 p-4 sm:p-5">
              <h2 id="resume-chunks-title" className="text-xl font-semibold text-amber-200">Review chunks</h2>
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
            </div>
            <div className="flex items-center justify-between gap-3 border-t border-stone-700 pt-4">
              <button type="button" className={secondaryStyle} onClick={() => setWizardStep("upload")}>Back to résumé</button>
              <button type="button" className={buttonStyle} onClick={() => setWizardStep("tester")}>Continue to testing</button>
            </div>
          </>
        ) : <p>Prepare a résumé first to review its chunks.</p>}
      </section>

      <section hidden={wizardStep !== "tester"} aria-labelledby="test-step-title" className="flex flex-col gap-4">
        <h2 id="test-step-title" className="sr-only">Test retrieval</h2>
        {preview && isFirstUploadFlow && testerVisited ? (
          <TestChat previewId={preview.ingestionId} transitionPending={pending === "review"}
            transitionError={reviewError} onGoBack={() => void review("go_back")}
            onApprove={() => void review("approve_test")} />
        ) : hasActiveResume && !isFirstUploadFlow ? (
          <>
            <TestChat />
            <div className="flex items-center justify-between gap-3 border-t border-stone-700 pt-4">
              <button type="button" className={secondaryStyle} onClick={() => setWizardStep("chunks")}>Back to chunks</button>
              <button type="button" className={buttonStyle} onClick={() => setWizardStep("profile")}>Continue to profile</button>
            </div>
          </>
        ) : <p>Approve the reviewed chunks to test this résumé.</p>}
      </section>

      <section hidden={wizardStep !== "profile"} aria-labelledby="profile-step-title" className="flex flex-col gap-4">
        <h2 id="profile-step-title" className="sr-only">Review profile</h2>
        {publishedMessage && isFirstUploadFlow && <p role="status" className="text-emerald-300">The résumé and portfolio profile are published.</p>}
        {preview && isFirstUploadFlow && profileVisited ? (
          <ProfileEditor active={null} chatConfiguration={chatConfiguration} chatModelLabel={chatModelLabel} preparedIngestionId={preview.ingestionId} publicPdfApproved={true}
            preparedPiiRedactionEnabled={preview.piiRedactionEnabled}
            transitionPending={pending === "review"} onBackToTesting={() => void review("back_to_testing")}
            onComplete={() => {
              setPublishedMessage(true);
              router.refresh();
            }} />
        ) : hasActiveResume && !isFirstUploadFlow ? (
          <ProfileEditor active={active} chatConfiguration={chatConfiguration} chatModelLabel={chatModelLabel} activePiiRedactionEnabled={activePiiRedactionEnabled} publicPdfApproved={publicPdfApproved}
            onBackToTesting={() => setWizardStep("tester")} onComplete={() => router.refresh()} />
        ) : <p>Complete chunk review and testing before editing the profile.</p>}
        {reviewError && <p role="alert" className="mt-3 text-red-300">{reviewError}</p>}
      </section>

      {pending === "review" && <p role="status">Saving review…</p>}
    </section>
  );
}
