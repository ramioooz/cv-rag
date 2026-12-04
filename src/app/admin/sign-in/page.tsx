import { safeAdminReturnPath } from "../../../lib/admin/return-path";

export default async function AdminSignInPage({ searchParams }: {
  searchParams: Promise<{ next?: string | string[]; error?: string | string[] }>;
}) {
  const params = await searchParams;
  const returnPath = safeAdminReturnPath(params.next);
  const messages: Record<string, string> = {
    invalid: "Sign-in failed. Check your password and try again.",
    "rate-limited": "Too many sign-in attempts. Please wait and try again.",
    unavailable: "Sign-in is temporarily unavailable. Try again later.",
  };
  const error = typeof params.error === "string" ? messages[params.error] : undefined;

  return (
    <main className="grid min-h-dvh place-items-center bg-stone-950 px-5 py-8 text-stone-100">
      <section
        aria-labelledby="sign-in-title"
        className="w-full max-w-sm rounded-xl border border-stone-800 bg-stone-900 p-6 sm:p-8"
      >
        <h1 id="sign-in-title" className="text-2xl font-semibold tracking-tight">
          Admin sign-in
        </h1>

        <form
          method="post"
          action={`/api/admin/sign-in?next=${encodeURIComponent(returnPath)}`}
          className="mt-6 grid gap-4"
        >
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
          {error && (
            <p role="alert" aria-live="polite" className="rounded-lg border border-red-900 bg-red-950/40 px-3 py-2 text-sm text-red-200">
              {error}
            </p>
          )}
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
