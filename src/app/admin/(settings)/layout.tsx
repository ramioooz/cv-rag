import type { ReactNode } from "react";
import AdminNavigation from "../admin-navigation";
import AdminRouteCache from "./admin-route-cache";

export default function AdminSettingsLayout({ children }: { children: ReactNode }) {
  return <div className="min-h-dvh bg-stone-950 text-stone-100">
    <header className="border-b border-stone-800">
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-5 py-4 sm:px-8">
        <span className="font-semibold text-amber-200">Portfolio administration</span>
        <form method="post" action="/api/admin/sign-out" className="shrink-0">
          <button type="submit" className="rounded-lg border border-stone-600 px-4 py-2 text-sm font-medium hover:border-amber-200 hover:text-amber-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-200">
            Sign out
          </button>
        </form>
      </div>
    </header>
    <main className="mx-auto max-w-7xl px-5 py-8 sm:px-8 sm:py-12">
      <h1 className="mb-6 text-3xl font-semibold tracking-tight sm:text-4xl">Resume administration</h1>
      <div className="grid gap-6 lg:grid-cols-[14rem_minmax(0,1fr)] lg:items-start">
        <AdminNavigation />
        <div className="min-w-0"><AdminRouteCache>{children}</AdminRouteCache></div>
      </div>
    </main>
  </div>;
}
