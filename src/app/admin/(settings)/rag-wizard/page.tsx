import { requireAdminPageAccess } from "../../../../lib/admin/page-access";

export default async function RagWizardPage() {
  await requireAdminPageAccess("/admin/rag-wizard");
  return null;
}
