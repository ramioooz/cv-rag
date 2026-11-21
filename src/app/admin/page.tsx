import { readResumeReplacement, ReplacementError } from "../../lib/resume/replacement";
import { resumeIdPattern } from "../../lib/resume/download";
import { Suspense } from "react";
import IngestionHistory from "./ingestion-history";
import ProfileEditor from "./profile-editor";
import ResumeEditor from "./resume-editor";
import ResumeDownload from "./resume-download";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { hasAdminSession } from "../../lib/admin/access";
import { sessionCookie } from "../../lib/admin/session";
import { readActivePortfolioProfile } from "../../lib/portfolio/profile";
import { readActiveResumeDownload } from "../../lib/resume/download";
import Link from "next/link";

async function ActiveProfileEditor() {
  const active = await readActivePortfolioProfile().catch(() => null);
  return <ProfileEditor key={active?.activeResumeId ?? active?.status} active={active} />;
}

async function ActiveResumeDownload() {
  const active = await readActiveResumeDownload().catch(() => undefined);
  const state = active && { activeResumeId: active.activeResumeId, filename: active.filename, approved: active.approved };
  return <ResumeDownload key={`${active?.activeResumeId}:${active?.approved}`} active={state} />;
}

export default async function AdminPage({ searchParams }: { searchParams: Promise<{replacementId?: string | string[]}> }) {
  const token = (await cookies()).get(sessionCookie)?.value;
  if (!hasAdminSession(token)) redirect("/admin/sign-in");

  const { replacementId } = await searchParams;
  const hasCandidateRoute = replacementId !== undefined;
  let replacement = null;
  let replacementError = "";
  if (replacementId !== undefined) {
    if (typeof replacementId !== "string" || !resumeIdPattern.test(replacementId)) replacementError = "Select a valid replacement from ingestion history.";
    else {
      try { replacement = await readResumeReplacement(replacementId, AbortSignal.timeout(5000)); }
      catch (error) { replacementError = error instanceof ReplacementError ? error.message : "Could not load the replacement review. Refresh or prepare the PDF again."; }
    }
  }
  const activeProfile = await readActivePortfolioProfile().catch(() => null);
  const hasLiveProfile = activeProfile?.status === "published" || activeProfile?.status === "profile_pending";
  const showHistory = !hasCandidateRoute || !replacement;
  return (
    <div className="min-h-dvh bg-stone-950 text-stone-100">
      <header className="border-b border-stone-800">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-4 px-5 py-4 sm:px-8">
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
      <main className="mx-auto max-w-5xl space-y-6 px-5 py-8 sm:px-8 sm:py-12">
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Resume administration</h1>
        <ResumeEditor key={replacement?.ingestionId ?? "new"} initial={replacement} initialError={replacementError} />
        {hasCandidateRoute && <Link href="/admin" className="inline-block text-sm text-amber-200 underline">Return to administration</Link>}
        {hasLiveProfile && <Suspense fallback={<p role="status" className="text-stone-300">Loading download approval…</p>}>
          <ActiveResumeDownload />
        </Suspense>}
        {showHistory && hasLiveProfile && <>
          <Suspense fallback={<p role="status" className="text-stone-300">Loading ingestion history…</p>}>
            <IngestionHistory />
          </Suspense>
        </>}
        {!hasCandidateRoute && hasLiveProfile && <>
          <Suspense fallback={<p role="status" className="text-stone-300">Loading portfolio profile…</p>}>
            <ActiveProfileEditor />
          </Suspense>
        </>}
      </main>
    </div>
  );
}
