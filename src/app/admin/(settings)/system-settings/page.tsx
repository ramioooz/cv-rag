import SystemControls from "../../system-controls";
import { requireAdminPageAccess } from "../../../../lib/admin/page-access";

export default async function SystemSettingsPage() {
  await requireAdminPageAccess("/admin/system-settings");
  return <SystemControls />;
}
