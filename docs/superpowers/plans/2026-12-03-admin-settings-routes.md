# Admin Settings Routes Implementation Plan

> **For implementation:** Work on branch `admin-settings-routes` after this plan is approved. Keep this PR separate from provider-readiness gating.

**Goal:** Give each administration section a protected, bookmarkable route while preserving the current vertical menu and page design.

**Architecture:** Add a root administration layout for `noindex` metadata and a route-group layout for the shared header and vertical navigation, keeping the sign-in screen outside that shell. Each section gets a server page that checks the administrator session. Sign-in preserves only approved local admin destinations. `/admin` redirects to Provider Settings.

**Tech Stack:** Application router, TypeScript, server-rendered pages, SQL-backed settings.

**Spec:** Requirements approved in the current conversation; this plan covers routing PR 1 only.

## Global Constraints

- Keep the menu vertical and preserve its existing order and styling.
- `/admin` redirects to `/admin/provider-settings`.
- Routes: `/admin/provider-settings`, `/admin/rag-wizard`, `/admin/public-profile-settings`, `/admin/system-settings`.
- Every administration page checks the existing signed administrator session; retain existing API authorization checks.
- The sign-in return target must be one of the known local administration routes; otherwise use `/admin/provider-settings`.
- Apply `noindex` to the administration route tree.
- PR 1 does not add provider-readiness gating, settings migrations, or public-site crawler controls. The RAG Wizard remains available to signed-in administrators until PR 2.
- Add or update only the focused tests below; do not create a per-route test matrix.
- Use neutral names in the branch, commit, PR, and added comments.

## Review Focus

- Unauthenticated direct routes redirect to sign-in, and a successful sign-in returns to the requested local route.
- An external or malformed return target falls back to Provider Settings.
- Navigation follows the URL on direct navigation, refresh, and browser back/forward.
- All admin pages carry `noindex`; existing API authorization remains in place.

---

### Task 1: Build the protected routed administration pages

**Files:**
- Create: `src/app/admin/layout.tsx`
- Create: `src/app/admin/(settings)/layout.tsx`
- Modify: `src/app/admin/admin-navigation.tsx`
- Modify: `src/app/admin/page.tsx`
- Create: `src/app/admin/admin-page-data.ts`
- Create: `src/lib/admin/page-access.ts`
- Create: `src/app/admin/(settings)/provider-settings/page.tsx`
- Create: `src/app/admin/(settings)/rag-wizard/page.tsx`
- Create: `src/app/admin/(settings)/public-profile-settings/page.tsx`
- Create: `src/app/admin/(settings)/system-settings/page.tsx`
- Modify: `src/app/admin/page.test.ts`
- Create: `src/lib/admin/page-access.test.ts`

**Interfaces:**
- `requireAdminPageAccess(returnPath: string): Promise<void>` checks the existing session cookie and redirects unauthenticated requests to sign-in.
- `loadAdminPageData(options?: { includeChunks?: boolean })` loads the profile, download, privacy setting, and optional résumé chunks with existing error handling.
- Each section page checks session access before loading or rendering its content.

- [ ] Add the page access helper using the existing session verification and cookie.
- [ ] Extract the résumé and profile data loading into the shared admin data helper.
- [ ] Add the four section pages, retaining their existing components and behavior; the RAG Wizard is session-protected but not provider-gated in this PR.
- [ ] Add `noindex` metadata in the root administration layout and the shared header, sign-out form, and vertical navigation in the `(settings)` route-group layout.
- [ ] Change the navigation buttons to route links with path-based active state while preserving order and styling.
- [ ] Change `/admin` to redirect to `/admin/provider-settings`.
- [ ] Update the existing page test for the redirect and add one focused test for unauthenticated page access.

### Task 2: Preserve and validate deep links through sign-in

**Files:**
- Create: `src/lib/admin/return-path.ts`
- Modify: `src/app/admin/sign-in/page.tsx`
- Modify: `src/app/api/admin/sign-in/route.ts`
- Modify: `src/app/api/admin/sign-in/route.test.ts`

**Interfaces:**
- `safeAdminReturnPath(value: unknown): string` returns one of the approved local section routes or `/admin/provider-settings`.
- The sign-in page accepts `next` as a query parameter and submits it as a hidden form field.
- The sign-in handler redirects to the safe destination only after the administrator secret succeeds.

- [ ] Implement the allowlisted return-path helper.
- [ ] Carry the requested route through the sign-in form and successful sign-in response.
- [ ] Update the existing sign-in test for a valid local route and an unsafe destination fallback.
- [ ] Keep existing API authorization checks unchanged.

### Review and delivery

- [ ] Review the diff for preserved page behavior, vertical navigation, session checks, and neutral naming.
- [ ] Report the focused test cases for the user's verification; do not expand tests or run the suite unless requested.
- [ ] Commit with `Add navigable admin settings routes`, push `admin-settings-routes`, and open a PR titled `Add navigable routes for admin settings` against `main`.
- [ ] Leave the PR open for the user to test and merge. After merge is confirmed, sync local `main` with remote `main` and delete the verified-merged feature branch locally and remotely.
