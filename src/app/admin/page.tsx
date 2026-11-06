import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { sessionCookie, verifySession } from "../../lib/admin/session";

export default async function AdminPage() {
  const token = (await cookies()).get(sessionCookie)?.value;
  if (!verifySession(token, process.env.ADMIN_SESSION_SECRET)) {
    redirect("/admin/sign-in");
  }

  return <main><h1>Resume administration</h1></main>;
}
