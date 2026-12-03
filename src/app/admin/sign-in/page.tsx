import { safeAdminReturnPath } from "../../../lib/admin/return-path";

export default async function AdminSignInPage({ searchParams }: {
  searchParams: Promise<{ next?: string | string[] }>;
}) {
  const params = await searchParams;
  const returnPath = safeAdminReturnPath(params.next);

  return (
    <main className="grid min-h-dvh place-items-center bg-stone-950 px-5 py-8 text-stone-100">
      <section
        aria-labelledby="sign-in-title"
        className="w-full max-w-sm rounded-xl border border-stone-800 bg-stone-900 p-6 sm:p-8"
      >
        <h1 id="sign-in-title" className="text-2xl font-semibold tracking-tight">
          Admin sign-in
        </h1>

        <form method="post" action="/api/admin/sign-in" className="mt-6 grid gap-4">
          <input type="hidden" name="next" value={returnPath} />
          <div className="grid gap-2">
            <label htmlFor="password" className="text-sm font-medium text-stone-300">
              Admin password
            </label>
            <input
              id="password"
              name="password"
              type="password"
              autoComplete="current-password"
              required
              className="w-full rounded-lg border border-stone-600 bg-stone-950 px-3 py-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-200"
            />
          </div>
          <button
            type="submit"
            className="rounded-lg bg-amber-200 px-4 py-2 font-semibold text-stone-950 hover:bg-amber-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-200"
          >
            Sign in
          </button>
        </form>
      </section>
    </main>
  );
}
