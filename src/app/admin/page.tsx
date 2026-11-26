import ResumeEditor from "./resume-editor";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { hasAdminSession } from "../../lib/admin/access";
import { sessionCookie } from "../../lib/admin/session";
import { readActivePortfolioProfile, readActiveResumeChunks, type ActiveResumeChunk, type ActivePortfolioProfile } from "../../lib/portfolio/profile";
import { readActiveResumeDownload } from "../../lib/resume/download";
import AdminNavigation from "./admin-navigation";
import SystemControls from "./system-controls";
import ProviderSettings from "./provider-settings";
import PublicProfileSettings from "./public-profile-settings";
import { adminErrorDetail } from "../../lib/admin/error-detail";
import { getPiiRedactionSettings } from "../../lib/resume/pii-settings";

export default async function AdminPage() {
  const token = (await cookies()).get(sessionCookie)?.value;
  if (!hasAdminSession(token)) redirect("/admin/sign-in");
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
      readActiveResumeDownload(), readActiveResumeChunks(),
    ]);
    if (downloadResult.status === "fulfilled") download = downloadResult.value;
    else downloadError = adminErrorDetail(downloadResult.reason, "Could not load CV access approval.");
    if (chunksResult.status === "fulfilled") chunks = chunksResult.value;
    else chunksError = adminErrorDetail(chunksResult.reason, "Could not load the published résumé chunks.");
  }
  const confirmedFirstUpload = active?.status === "no_resume" && !active.activeResumeId;
  let activePiiRedactionEnabled = true;
  try { activePiiRedactionEnabled = (await getPiiRedactionSettings()).active; }
  catch { /* Fail closed in the editor if the privacy setting cannot be loaded. */ }

  return (
    <div className="min-h-dvh bg-stone-950 text-stone-100">
      <header className="border-b border-stone-800">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-5 py-4 sm:px-8">
          <span className="font-semibold text-amber-200">Portfolio administration</span>
          <form method="post" action="/api/admin/sign-out" className="shrink-0">
            <button
              type="submit"
              className="rounded-lg border border-stone-600 px-4 py-2 text-sm font-medium hover:border-amber-200 hover:text-amber-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-200"
            >
              Sign out
            </button>
          </form>
        </div>
      </header>
      <main className="mx-auto max-w-7xl px-5 py-8 sm:px-8 sm:py-12">
        <h1 className="mb-6 text-3xl font-semibold tracking-tight sm:text-4xl">Resume administration</h1>
        <AdminNavigation
          setup={active === null
            ? <p role="alert" className="rounded-xl border border-stone-800 bg-stone-900 p-5 text-red-300">{activeError ?? "Could not load the active profile."}</p>
            : <ResumeEditor key={active?.activeResumeId ?? active?.status}
              active={active} firstUpload={confirmedFirstUpload}
              activePiiRedactionEnabled={activePiiRedactionEnabled}
              activeChunks={chunks} activeChunksAvailable={chunksError === undefined} activeChunksError={chunksError}
              activeResumeFilename={download?.filename} activeResumeStoragePath={download?.storagePath ?? undefined}
              publicPdfApproved={download?.approved} />}
          systemSettings={<SystemControls />}
          providerSettings={<ProviderSettings />}
          publicProfileSettings={<PublicProfileSettings active={active} download={download} profileError={activeError} downloadError={downloadError}
            piiRedactionEnabled={activePiiRedactionEnabled} />}
        />
      </main>
    </div>
  );
}
