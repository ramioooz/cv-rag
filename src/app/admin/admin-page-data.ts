import "server-only";
import { adminErrorDetail } from "../../lib/admin/error-detail";
import { readActivePortfolioProfile, readActiveResumeChunks, type ActivePortfolioProfile, type ActiveResumeChunk } from "../../lib/portfolio/profile";
import { readActiveResumeDownload } from "../../lib/resume/download";
import { getPiiRedactionSettings } from "../../lib/resume/pii-settings";

type AdminPageDataOptions = { includeChunks?: boolean };

export async function loadAdminPageData({ includeChunks = false }: AdminPageDataOptions = {}) {
  let active: ActivePortfolioProfile | null = null;
  let activeError: string | undefined;
  try { active = await readActivePortfolioProfile(); }
  catch (error) { activeError = adminErrorDetail(error, "Could not load the active profile."); }

  let download: Awaited<ReturnType<typeof readActiveResumeDownload>> | null = null;
  let downloadError: string | undefined;
  let chunks: ActiveResumeChunk[] = [];
  let chunksError: string | undefined;
  if (active?.activeResumeId) {
    const [downloadResult, chunksResult] = await Promise.allSettled([
      readActiveResumeDownload(),
      includeChunks ? readActiveResumeChunks() : Promise.resolve<ActiveResumeChunk[] | null>(null),
    ]);
    if (downloadResult.status === "fulfilled") download = downloadResult.value;
    else downloadError = adminErrorDetail(downloadResult.reason, "Could not load CV access approval.");
    if (chunksResult.status === "fulfilled" && chunksResult.value) chunks = chunksResult.value;
    else if (chunksResult.status === "rejected") chunksError = adminErrorDetail(chunksResult.reason, "Could not load the published résumé chunks.");
  }

  let activePiiRedactionEnabled = true;
  try { activePiiRedactionEnabled = (await getPiiRedactionSettings()).active; }
  catch { /* Fail closed in the editor if the privacy setting cannot be loaded. */ }

  return { active, activeError, download, downloadError, chunks, chunksError, activePiiRedactionEnabled };
}
