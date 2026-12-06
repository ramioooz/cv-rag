import AnalyticsDashboard from "../../analytics-dashboard";
import { requireAdminPageAccess } from "../../../../lib/admin/page-access";

export default async function AnalyticsPage() {
  await requireAdminPageAccess("/admin/analytics");
  return <AnalyticsDashboard />;
}
