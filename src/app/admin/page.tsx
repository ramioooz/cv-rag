import { Suspense } from "react";
import IngestionHistory from "./ingestion-history";
import ProfileEditor from "./profile-editor";
import ResumeEditor from "./resume-editor";
import ResumeDownload from "./resume-download";
import TestChat from "./test-chat";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { hasAdminSession } from "../../lib/admin/access";
import { sessionCookie } from "../../lib/admin/session";
import { readActivePortfolioProfile } from "../../lib/portfolio/profile";
import { readActiveResumeDownload } from "../../lib/resume/download";

async function ActiveResumeDownload() {
  const active = await readActiveResumeDownload().catch(() => undefined);
  const state = active && { activeResumeId: active.activeResumeId, filename: active.filename, approved: active.approved };
  return <ResumeDownload key={`${active?.activeResumeId}:${active?.approved}`} active={state} />;
}

export default async function AdminPage() {
  const token = (await cookies()).get(sessionCookie)?.value;
  if (!hasAdminSession(token)) redirect("/admin/sign-in");
  const active = await readActivePortfolioProfile().catch(() => null);
  const hasResume = Boolean(active?.activeResumeId);
  const confirmedFirstUpload = active?.status === "no_resume" && !active.activeResumeId;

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
        {active === null
          ? <p role="alert" className="rounded-xl border border-stone-800 bg-stone-900 p-5 text-amber-200">Could not confirm the active résumé. Refresh the page and try again.</p>
          : <ResumeEditor firstUpload={confirmedFirstUpload} />}
        {hasResume && (
          <>
            <Suspense fallback={<p role="status" className="text-stone-300">Loading download approval…</p>}>
              <ActiveResumeDownload />
            </Suspense>
            <Suspense fallback={<p role="status" className="text-stone-300">Loading ingestion history…</p>}>
              <IngestionHistory />
            </Suspense>
            <Suspense fallback={<p role="status" className="text-stone-300">Loading portfolio profile…</p>}>
              <ProfileEditor key={active?.activeResumeId ?? active?.status} active={active} />
            </Suspense>
            <TestChat />
          </>
        )}
      </main>
    </div>
  );
}
