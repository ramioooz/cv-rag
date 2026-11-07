import { Suspense } from "react";
import IngestionHistory from "./ingestion-history";
import ResumeEditor from "./resume-editor";
import TestChat from "./test-chat";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { hasAdminSession } from "../../lib/admin/access";
import { sessionCookie } from "../../lib/admin/session";

export default async function AdminPage() {
  const token = (await cookies()).get(sessionCookie)?.value;
  if (!hasAdminSession(token)) redirect("/admin/sign-in");

  return (
    <main className="mx-auto max-w-3xl space-y-6 p-6">
      <h1 className="text-2xl font-semibold">Resume administration</h1>
      <ResumeEditor />
      <Suspense fallback={<p role="status">Loading ingestion history…</p>}>
        <IngestionHistory />
      </Suspense>
      <TestChat />
      <form method="post" action="/api/admin/sign-out">
        <button type="submit">Sign out</button>
      </form>
    </main>
  );
}
