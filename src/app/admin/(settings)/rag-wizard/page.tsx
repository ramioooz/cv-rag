import ResumeEditor from "../../resume-editor";
import { loadAdminPageData } from "../../admin-page-data";
import { requireAdminPageAccess } from "../../../../lib/admin/page-access";

export default async function RagWizardPage() {
  await requireAdminPageAccess("/admin/rag-wizard");
  const { active, activeError, download, downloadError, chunks, chunksError, activePiiRedactionEnabled } = await loadAdminPageData({ includeChunks: true });
  const confirmedFirstUpload = active?.status === "no_resume" && !active.activeResumeId;

  return active === null
    ? <p role="alert" className="rounded-xl border border-stone-800 bg-stone-900 p-5 text-red-300">{activeError ?? "Could not load the active profile."}</p>
    : <ResumeEditor key={active.activeResumeId ?? active.status}
      active={active} firstUpload={confirmedFirstUpload}
      activePiiRedactionEnabled={activePiiRedactionEnabled}
      activeChunks={chunks} activeChunksAvailable={chunksError === undefined} activeChunksError={chunksError}
      activeResumeFilename={download?.filename} activeResumeStoragePath={download?.storagePath ?? undefined}
      publicPdfApproved={download?.approved} />;
}
