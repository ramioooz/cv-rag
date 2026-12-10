import type { ReactNode } from "react";
import { cookies } from "next/headers";
import AdminNavigation from "../admin-navigation";
import ResumeEditor from "../resume-editor";
import AdminSettingsContent from "./admin-settings-content";
import { loadAdminPageData } from "../admin-page-data";
import { hasAdminSession } from "../../../lib/admin/access";
import { sessionCookie } from "../../../lib/admin/session";
import { getProviderSetupReadiness } from "../../../lib/admin/provider-readiness";
import { getActiveChatConfiguration, getEffectiveEmbeddingConfiguration } from "../../../lib/ai/provider-settings";
import { chatModels } from "../../../lib/ai/provider-registry";

export default async function AdminSettingsLayout({ children }: { children: ReactNode }) {
  const sessionToken = (await cookies()).get(sessionCookie)?.value;
  const isAdmin = hasAdminSession(sessionToken);
  const readiness = isAdmin ? await getProviderSetupReadiness() : null;
  const ragWizardEnabled = readiness?.ready === true;
  const data = ragWizardEnabled
    ? await loadAdminPageData({ includeChunks: true })
    : null;
  const embeddingConfiguration = ragWizardEnabled ? await getEffectiveEmbeddingConfiguration() : null;
  const chatConfiguration = ragWizardEnabled ? await getActiveChatConfiguration() : null;
  const chatModelLabel = chatConfiguration
    ? chatModels[chatConfiguration.provider].find(({ id }) => id === chatConfiguration.model)?.label ?? chatConfiguration.model
    : null;
  const confirmedFirstUpload = data?.active?.status === "no_resume" && !data.active.activeResumeId;
  const ragWizard = data === null ? null : data.active === null
    ? <p role="alert" className="rounded-xl border border-stone-800 bg-stone-900 p-5 text-red-300">{data.activeError ?? "Could not load the active profile."}</p>
    : <ResumeEditor
      active={data.active} firstUpload={confirmedFirstUpload}
      embeddingConfiguration={embeddingConfiguration!}
      chatConfiguration={chatConfiguration!} chatModelLabel={chatModelLabel!}
      activePiiRedactionEnabled={data.activePiiRedactionEnabled}
      activeChunks={data.chunks} activeChunksAvailable={data.chunksError === undefined} activeChunksError={data.chunksError}
      activeResumeFilename={data.download?.filename} activeResumeStoragePath={data.download?.storagePath ?? undefined}
      publicPdfApproved={data.download?.approved} />;

  return <div className="min-h-dvh bg-stone-950 text-stone-100">
    <header className="border-b border-stone-800">
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-5 py-4 sm:px-8">
        <span className="font-semibold text-amber-200">PORTFOLIO ADMINISTRATION</span>
        <form method="post" action="/api/admin/sign-out" className="shrink-0">
          <button type="submit" className="rounded-lg border border-stone-600 px-4 py-2 text-sm font-medium hover:border-amber-200 hover:text-amber-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-200">
            Sign out
          </button>
        </form>
      </div>
    </header>
    <main className="mx-auto max-w-7xl px-5 py-8 sm:px-8 sm:py-12">
      <h1 className="sr-only">Resume administration</h1>
      <div className="grid gap-6 lg:grid-cols-[auto_minmax(0,1fr)] lg:items-start">
        <AdminNavigation ragWizardEnabled={ragWizardEnabled} />
        <div className="min-w-0"><AdminSettingsContent ragWizard={ragWizard}>{children}</AdminSettingsContent></div>
      </div>
    </main>
  </div>;
}
