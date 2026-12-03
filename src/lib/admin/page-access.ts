import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { hasAdminSession } from "./access";
import { getProviderSetupReadiness } from "./provider-readiness";
import { sessionCookie } from "./session";

export async function requireAdminPageAccess(returnPath: string): Promise<void> {
  const token = (await cookies()).get(sessionCookie)?.value;
  if (!hasAdminSession(token)) {
    redirect(`/admin/sign-in?next=${encodeURIComponent(returnPath)}`);
  }
}

export async function requireAdminWizardPageAccess(): Promise<void> {
  await requireAdminPageAccess("/admin/rag-wizard");
  if (!(await getProviderSetupReadiness()).ready) {
    redirect("/admin/provider-settings?setup=required");
  }
}
