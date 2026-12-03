import PublicProfileSettings from "../../public-profile-settings";
import { loadAdminPageData } from "../../admin-page-data";
import { requireAdminPageAccess } from "../../../../lib/admin/page-access";

export default async function PublicProfileSettingsPage() {
  await requireAdminPageAccess("/admin/public-profile-settings");
  const { active, activeError, download, downloadError, activePiiRedactionEnabled } = await loadAdminPageData();

  return <PublicProfileSettings active={active} download={download} profileError={activeError} downloadError={downloadError}
    piiRedactionEnabled={activePiiRedactionEnabled} />;
}
