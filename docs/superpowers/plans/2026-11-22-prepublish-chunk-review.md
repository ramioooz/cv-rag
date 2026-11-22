# Test Reviewed Chunks Before Publication Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a private edit → test → profile-review sequence before the first résumé can be published.

**Architecture:** Persist the candidate review stage and embeddings in `prepared_resume_chunks`. Add admin-only candidate hybrid retrieval against that staged revision, and reuse the stored document embeddings during eventual publication. The initial flow stops at draft-only profile review.

**Tech Stack:** TypeScript, server-rendered web UI, PostgreSQL with vector search, embedding and answer-generation APIs.

**Spec:** `docs/superpowers/specs/2026-11-22-prepublish-chunk-review-design.md`

## Global Constraints

- Never expose prepared chunks through public retrieval or publish them during this flow.
- Bind review and test requests to one prepared ingestion ID and its approved content revision.
- A change after **Go back** invalidates prior approval and requires re-embedding before testing; unchanged text can reuse staged embeddings.
- Preserve the existing already-published résumé replacement flow in this step.
- Keep final résumé and profile publication out of scope.
- Use existing authentication, rate-limit and shared provider-budget controls; do not add a paid fallback.

## Review Focus

- Stale candidate ID or active résumé change: reject without testing or publication.
- Edited, empty, unsafe, or redaction-bearing chunks: reject before approval and embeddings.
- Candidate retrieval request for a non-testing stage: reject.
- No matching candidate chunks: return a grounded no-evidence answer without leaking live chunks.
- Repeated final publication: reuse stored embeddings and preserve idempotency.

---

### Task 1: Persist review stages and search prepared chunks

**Files:**
- Create: `supabase/migrations/20261122103000_stage_reviewed_chunks_for_testing.sql`
- Modify: `supabase/tests/retrieval_pipeline.sql`

**Interfaces:**
- Add a persisted stage for editing, testing, and profile review on prepared ingestion attempts.
- Add `review_stage` and `approved_content_hash` state to prepared attempts.
- Add RPCs to approve a reviewed revision plus embeddings, return it to editing, advance it to profile review, retrieve candidate hybrid matches only in testing stage, and read approved prepared chunks only in profile-review stage.
- Preserve candidate identity, expected-active checks, content hash, and existing RLS boundaries.

- [x] Write SQL assertions for service-only access, stage transitions, stale IDs, mismatched chunk counts, and candidate-only hybrid search.
- [x] Implement the migration functions and required prepared-chunk text-search index.
- [x] Run migration and SQL assertions in a rollback-only local database transaction. The local database already records an unrelated migration version `20261122100000`, so this migration uses the next free version `20261122103000`.

### Task 2: Add server APIs for chunk approval and candidate testing

**Files:**
- Create: `src/app/api/admin/resume/review/route.ts`
- Create: `src/app/api/admin/resume/review/route.test.ts`
- Modify: `src/app/api/admin/test-chat/route.ts`
- Modify: `src/lib/chat/retrieval.ts`
- Modify: `src/app/api/admin/test-chat/route.test.ts`
- Modify: `src/lib/chat/retrieval.test.ts`

**Interfaces:**
- Review API actions accept the candidate ID and exact chunk contents; initial approval validates and embeds the reviewed text, **Go back** returns the candidate to editing, and **Approve** advances to profile review.
- `retrievePreparedResumeContext(ingestionId, question, options)` embeds the query, calls candidate hybrid retrieval, applies existing deterministic reranking, and returns only the candidate's chunks.
- Test chat accepts an optional preview candidate ID; without it, preserve the existing published-résumé behavior.

- [x] Write route tests for authentication, unsafe content, missing/invalid candidate IDs, rate limits, and candidate test answers; SQL assertions cover stage enforcement.
- [x] Implement review actions and candidate retrieval without changing public retrieval.
- [x] Run focused API and retrieval tests.

### Task 3: Generate profile drafts from approved prepared chunks

**Files:**
- Modify: `src/lib/portfolio/draft.ts`
- Modify: `src/app/api/admin/profile/route.ts`
- Create: `src/lib/portfolio/draft.test.ts`
- Create: `src/app/api/admin/profile/route.test.ts`

**Interfaces:**
- Candidate draft generation accepts only a prepared ingestion ID in profile-review stage and reads its approved prepared chunks.
- Preserve the existing active-profile draft and publish behavior.

- [x] Write tests rejecting draft generation outside profile-review stage and verifying the candidate text source.
- [x] Implement the prepared-chunk draft source and stage check.
- [x] Run focused profile-draft tests.

### Task 4: Implement the edit, test, and profile-review UI stages

**Files:**
- Modify: `src/app/admin/page.tsx`
- Modify: `src/app/admin/resume-editor.tsx`
- Modify: `src/app/admin/test-chat.tsx`
- Modify: `src/app/admin/profile-editor.tsx`
- Create: `src/lib/resume/review-flow.ts`
- Create: `src/lib/resume/review-flow.test.ts`
- Modify: `src/app/admin/page.test.ts`
- Modify: `src/app/admin/profile-editor.test.ts`

**Interfaces:**
- `AdminPage` passes an initial-setup flag to `ResumeEditor`; the current replacement flow remains unchanged.
- `ResumeEditor` uses `review-flow.ts` to enforce editing, testing, and profile-review stages.
- Candidate test chat receives `previewId`, `onGoBack`, and `onApprove`; edits are disabled in testing.
- Candidate profile review uses the prepared ingestion ID, can generate and edit a draft, and has no publication control.

- [x] Write focused state-transition tests for edit, approve-to-test, go-back, and approve-to-profile-review; update existing render tests for first-upload and draft-only profile controls.
- [x] Implement the staged UI and keep the live portfolio unchanged.
- [x] Run focused state and UI tests.

### Task 5: Reuse reviewed embeddings during eventual résumé publication

**Files:**
- Modify: `supabase/migrations/20261122103000_stage_reviewed_chunks_for_testing.sql`
- Modify: `src/app/api/admin/resume/publish/route.ts`
- Test: `src/app/api/admin/resume/publish/route.test.ts`

**Interfaces:**
- For candidates with staged embeddings matching the approved content hash, the publish RPC consumes those vectors instead of calling document embedding again.
- Preserve the existing embedding fallback for the current replacement flow, which remains unchanged in this step.
- Preserve idempotency, expected-active checks, and existing publication errors.

- [x] Write tests confirming publication does not call document embedding after review approval.
- [x] Implement stored-embedding publication while retaining the public activation transaction.
- [x] Run focused publish and migration validation tests.

### Task 6: Verify and prepare the review PR

**Files:**
- Modify: all implementation and test files above.

- [x] Run `npm test`, `npm run lint`, `npm run typecheck`, and the optimized production build.
- [x] Review the final diff for privacy boundaries, state transitions, and accidental publication; an independent review found no remaining issues.
- [x] Commit on the dedicated branch, push it, and open PR #175 targeting `main` that closes issue #174.
