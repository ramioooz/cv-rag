import { redirect } from "next/navigation";
import { defaultAdminPath } from "../../lib/admin/return-path";

export default function AdminPage(): never {
  redirect(defaultAdminPath);
}
