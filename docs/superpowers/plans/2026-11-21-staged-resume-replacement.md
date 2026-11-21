# Staged CV replacement wizard Implementation Plan

> **For agentic workers:** Follow this plan sequentially. Use the approved staged replacement design as authority. Each task has a focused test cycle. One independent whole-branch review occurs before the single review PR.

**Goal:** Replace the current duplicate profile-first review with a chunk-first wizard, then atomically publish approved candidate chunks and profile as one release.

**Architecture:** Keep each candidate private through chunk preparation, candidate chat testing, chunk approval, optional profile drafting/editing, profile approval and PDF-access approval. The final transaction activates the complete bundle. The active release remains available until that commit.

**Tech stack:** Existing TypeScript app, Supabase/Postgres, private storage, PDF parser, Gemini provider and UI dependencies. No new dependencies or providers.

**Spec:** `docs/superpowers/specs/2026-11-21-staged-resume-replacement-design.md` — approved by the user.

## Constraints

- Local implementation/rehearsal only; production remains unchanged.
- Preserve auth/origin checks, rate limits, redaction, instruction filtering, private assets and service-only RPCs.
- Candidate chunk and profile steps save revisions; each approval binds to exact server-calculated hashes.
- The profile step appears only after approved candidate chunks. Never duplicate the profile editor on the initial/review chunk step.
- Candidate chat runs only after an explicit click, against candidate chunks, through current shared limits, no retries/fallback/billing checks.
- PDF approval defaults off for a candidate. Preserve a separate immediate live consent revocation control.
- Profile, chunks, embeddings, photo/contact choice and candidate PDF consent activate atomically.
- No real provider calls in tests/rehearsal. Use a fake key and loopback dispatch guard.
- One local rehearsal, existing-quality checks, one PR. No per-question retrieval fixes or new benchmark cycle.

## Files

Modify:

- `docs/superpowers/specs/2026-11-21-staged-resume-replacement-design.md` and `docs/superpowers/plans/2026-11-21-staged-resume-replacement.md`: approved workflow and implementation record.
- `supabase/migrations/20261122100000_add_resume_replacement_workflow_stages.sql`: additive workflow stages, approval hashes and guarded atomic publish. Preserve the earlier applied migration.
- `supabase/tests/resume_replacement.sql`: stage, edit, approval, chunk-count, atomic publish and rollback assertions.
- `src/app/api/admin/resume/candidate-chat/route.ts` and `.test.ts`: authenticated, rate-limited candidate-only chat using deterministic lexical ranking.
- `src/app/api/admin/resume/replacement/route.ts` and `.test.ts`: separate chunk/profile saves and approvals.
- `src/app/api/admin/profile/route.ts` and `.test.ts`, `src/lib/portfolio/draft.ts`: allow profile drafting only from approved chunks.
- `src/lib/resume/replacement.ts` and `.test.ts`: typed stages, exact revisions, approval checks and publication behavior.
- `src/app/admin/page.tsx`, `src/app/admin/resume-editor.tsx`, and `src/app/admin/resume-replacement.tsx`: first-visit simplicity, upload, chunk test/review, profile stage, and final publish.
- `src/app/admin/profile-editor.test.ts`: guard stage visibility and the single final publish action.
- `src/app/admin/resume-download.tsx` and `.test.ts`: retain the live **View original CV** access/revocation control.
- `README.md` and `supabase/README.md`: explain staged review, candidate chat usage and local checks.

Keep the approved live-PDF control available during candidate review. Do not change production. Preserve earlier local UI fixes and the applied migration history.

Ruling: preserve the applied migration and add a later additive migration — it is already part of local database history, so editing it would make fresh installs differ from upgraded databases — cost if wrong: an extra migration file and transition path to maintain.

Ruling: use deterministic lexical selection for candidate chat — embedding private chunks before final approval adds provider usage and violates the no-provider-work preparation step; a single answer call still tests the chunks — cost if wrong: candidate chat may retrieve less relevant passages than vector retrieval until the final publish.

Ruling: keep candidate chunk ordering fixed while allowing content edits, additions and removals — metadata such as page and section is tied to source order; reordering would need a richer per-chunk save format to avoid misleading labels — cost if wrong: the owner cannot manually reorder chunks in this version.

## Tasks

### 1. Diagnose embedding failure and model error boundary

- Trace the screenshot's embedding error through provider admission, model dispatch and response handling using local logs/config state; do not print secrets or send the user's CV to a provider.
- Add only safe, actionable error classes for unavailable configuration, quota and provider/transport failure. Do not log raw provider bodies or credentials.
- Reproduce with local fake provider: expected failure category is visible in UI and previous active release checksum is unchanged.

### 2. Persisted workflow stages and approval hashes

- RED: SQL assertions reject profile drafting before chunk approval, reject stale chunk/profile approvals after edits, and reject final activation before both approvals.
- Implement private server-side stages and exact content hashes; keep initial candidate profile unset rather than copying approved fields into the chunk screen.
- Final activation requires the approved candidate chunk hash and profile hash, private asset choice, consent and embeddings; all switch under one transaction.
- Run full migration chain and rollback-only SQL checks in disposable DB; commit.

### 3. Candidate chat testing

- RED: unauthenticated/stale/unapproved candidate denied before provider work; approved candidate test reads only its sanitized chunks; active evidence never substituted.
- Implement protected route using current answer/retrieval helpers, candidate bounded evidence and existing chat rate/provider limits. Candidate is explicit request parameter; no background test call.
- Verify synthetic provider fixtures, privacy and response shape; commit.

### 4. Wizard interface and resume

- RED: upload shows only prepare step; chunk approval reveals profile step; profile approval reveals final summary; unsaved edits prevent progression; reload resumes saved stage; failures leave previous release unchanged.
- Prepare action returns chunk candidate only. Add edit/add/remove chunks and explicit candidate chat test. Keep source order and metadata intact. Approve exact saved chunk revision.
- Reveal optional profile draft/manual fields only after chunk approval. Approve the profile and contact choice. Preserve independent current-profile editing below.
- Retain explicit new-PDF consent, default off, and photo keep/replace/none as needed for release completeness. Candidate consent is separate from the live revoke control.
- Replace confusing dual buttons with step-specific primary actions and progress/error feedback. The final action publishes one saved approved release.
- Preserve query-link reload and history recovery. Add no duplicate profile form. Commit.

### 5. Consistent public release and original PDF

- Use one coherent snapshot for profile/navigation/download visibility. Keep inline original PDF delivery, safe descriptive name, no-store, stale-link and final active-consent recheck.
- Keep **View original CV** control for immediate revocation of the active PDF. Remove repeated replacement-specific settings elsewhere once verified.
- Verify old complete release remains visible until successful final activation; commit.

### 6. Local rehearsal, docs, review PR

- Run full test suite, lint, typecheck, build, full migration chain and SQL checks in disposable resources. Never reset owner local DB.
- One synthetic browser run: prepare chunks; candidate chat test; edit and approve chunks; generate/edit and approve profile; toggle contact/photo/PDF settings; failure and stale checks; final publish; verify public profile, photo, PDF bytes/name and candidate chat evidence version.
- Record embedding failure diagnosis without secrets; preserve previous local release for every failed path. No real provider dispatch; enforce loopback guard.
- Update docs, run one independent whole-branch review, address important findings with focused checks, commit/push feature branch and open one PR closing story #162 and tasks #163–168 with verification results. Stop before production.

## Review focus

1. Candidate chat cannot use active or stale chunks.
2. Approval binds to exact editable revision and cannot be bypassed by UI ordering.
3. No public resource switches before all approved artifacts are ready.
4. Live CV consent can be revoked immediately and remains effective during a concurrent replacement.
5. Provider errors and ambiguous activation do not trigger hidden retries or duplicate usage.
