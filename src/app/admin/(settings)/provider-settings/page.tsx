import ProviderSettings from "../../provider-settings";
import { requireAdminPageAccess } from "../../../../lib/admin/page-access";

export default async function ProviderSettingsPage() {
  await requireAdminPageAccess("/admin/provider-settings");
  return <ProviderSettings />;
}
