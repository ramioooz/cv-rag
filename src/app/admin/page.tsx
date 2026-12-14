import { redirect } from "next/navigation";
import { requireAdminPageAccess } from "../../lib/admin/page-access";
import { defaultAdminPath } from "../../lib/admin/return-path";
import { readActivePortfolioProfile } from "../../lib/portfolio/profile";

export default async function AdminPage(): Promise<never> {
  await requireAdminPageAccess(defaultAdminPath);
  const active = await readActivePortfolioProfile().catch(() => null);
  redirect(active?.status === "published" ? "/admin/rag-wizard" : "/admin/provider-settings");
}
