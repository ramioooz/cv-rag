import ResumeEditor from "./resume-editor";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { hasAdminSession } from "../../lib/admin/access";
import { sessionCookie } from "../../lib/admin/session";
import { readActivePortfolioProfile, readActiveResumeChunks } from "../../lib/portfolio/profile";
import { readActiveResumeDownload } from "../../lib/resume/download";
import AdminNavigation from "./admin-navigation";
import SystemControls from "./system-controls";
import PublicProfileSettings from "./public-profile-settings";

export default async function AdminPage() {
  const token = (await cookies()).get(sessionCookie)?.value;
  if (!hasAdminSession(token)) redirect("/admin/sign-in");
  const active = await readActivePortfolioProfile().catch(() => null);
  const [download, chunks] = active?.activeResumeId
    ? await Promise.all([
      readActiveResumeDownload().catch(() => undefined),
      readActiveResumeChunks().catch(() => undefined),
    ])
    : [null, []];
  const confirmedFirstUpload = active?.status === "no_resume" && !active.activeResumeId;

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
            ? <p role="alert" className="rounded-xl border border-stone-800 bg-stone-900 p-5 text-amber-200">Could not confirm the active résumé. Refresh the page and try again.</p>
            : <ResumeEditor key={active?.activeResumeId ?? active?.status}
              active={active} firstUpload={confirmedFirstUpload}
              activeChunks={chunks ?? []} activeChunksAvailable={chunks !== undefined}
              publicPdfApproved={download?.approved} />}
          systemSettings={<SystemControls />}
          publicProfileSettings={<PublicProfileSettings active={active} download={download} />}
        />
      </main>
    </div>
  );
}
