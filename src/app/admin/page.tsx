import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { hasAdminSession } from "../../lib/admin/access";
import { sessionCookie } from "../../lib/admin/session";

export default async function AdminPage() {
  const token = (await cookies()).get(sessionCookie)?.value;
  if (!hasAdminSession(token)) redirect("/admin/sign-in");

  return (
    <main>
      <h1>Resume administration</h1>
      <form method="post" action="/api/admin/sign-out">
        <button type="submit">Sign out</button>
      </form>
    </main>
  );
}
