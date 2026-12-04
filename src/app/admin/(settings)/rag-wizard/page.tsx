import { requireAdminWizardPageAccess } from "../../../../lib/admin/page-access";

export default async function RagWizardPage() {
  await requireAdminWizardPageAccess();
  return null;
}
