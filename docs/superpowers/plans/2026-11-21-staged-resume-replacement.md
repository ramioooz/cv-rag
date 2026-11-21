# Staged Resume Replacement Implementation Plan

**Execution:** Implement sequentially in `feature/staged-resume-replacement`, with one final independent branch review. Wait for approval of this final plan, exact file list and implementation delegation before changing application code.

**Goal:** Prepare and review a complete CV replacement locally, then activate its resume, profile, portrait choice and PDF consent together without an intermediate public outage.

**Architecture:** Persist a private replacement draft alongside the existing prepared ingestion. Validate the exact reviewed revision, prepare private assets and embeddings, then activate the bundle in one database transaction. Public navigation and page content share one release snapshot per request.

**Stack:** Existing application, database, private storage, PDF parser and model dependencies. No new dependency or provider.

**Spec:** `docs/superpowers/specs/2026-11-21-staged-resume-replacement-design.md` — approved by the user.

## Global constraints

- Local implementation and verification only. No production mutation, migration, publication or deployment under this plan.
- Preserve existing session/origin checks, operation limits, redaction, instruction filtering and service-only storage/database access.
- The existing live portfolio remains active through draft editing, validation, asset work, provider failure and failed activation.
- Every candidate starts with original-PDF download consent disabled; public contact consent remains separate.
- Keeping the existing photo is supported without requiring the owner to upload it again; prepare a private copy under the candidate path.
- Optional profile generation is explicit, uses the shared provider guard and never runs automatically during preparation/publication.
- Retain the 50-second publication work deadline and 60-second route duration. Use one shared abort signal through asset preparation, embedding and activation.
- No automatic provider retries, fallback model, billing lookup or added mandatory generation call.
- No repository secret-file edits, dependency installation, retrieval benchmark expansion or per-question fixes.
- One review PR, user-controlled merge, and separate approval for any later production rollout.

## Exact file list

Paths are relative to `/Users/rami/Documents/Projects/rag-portfolio-starter`.

### Create — 11 files

| File | Responsibility |
| --- | --- |
| `docs/superpowers/plans/2026-11-21-staged-resume-replacement.md` | This implementation and local verification plan. |
| `supabase/migrations/20261121170000_stage_complete_resume_replacements.sql` | Private drafts, revision/fingerprint checks, publication claims/receipts, atomic activation and a consistent public release read. |
| `supabase/tests/resume_replacement.sql` | Rollback-only initial/replacement, failure, stale-state, privacy and idempotency checks. |
| `src/lib/resume/replacement.ts` | Typed draft storage, validation, private portrait preparation and complete publication orchestration. |
| `src/lib/resume/replacement.test.ts` | Essential provider/storage failure, stale review, claim and retry guards. |
| `src/lib/portfolio/release.ts` | Parse and read a consistent profile/download release snapshot. |
| `src/app/api/admin/resume/replacement/route.ts` | Authenticated draft read/save/status operations. |
| `src/app/api/admin/resume/replacement/route.test.ts` | Authentication, origin, revision and privacy boundary checks for draft operations. |
| `src/app/api/admin/profile/route.test.ts` | Prepared-generation/live-edit boundary checks; this file does not currently exist. |
| `src/app/admin/profile-fields.tsx` | Reusable controlled profile/contact/photo fields, without network or publication actions. |
| `src/app/admin/resume-replacement.tsx` | Coordinated candidate review, draft saving, optional generation and final publication. |

### Modify — 26 files

| File | Change |
| --- | --- |
| `docs/superpowers/specs/2026-11-21-staged-resume-replacement-design.md` | Record written-design approval and link the implementation plan. |
| `src/lib/resume/prepare.ts` | Initialize private replacement state after preparing chunks; return the draft DTO without activation. |
| `src/lib/resume/download.ts` | Export/reuse strict download-state parsing for the release reader; retain live consent operations. |
| `src/lib/portfolio/profile.ts` | Export/reuse strict profile-state parsing; preserve standalone live profile publication. |
| `src/lib/portfolio/draft.ts` | Support validated candidate text; use the shared guarded provider and bounded optional generation. |
| `src/app/api/admin/resume/publish/route.ts` | Require a complete saved replacement and call the new orchestration path; reject CV-only legacy requests. |
| `src/app/api/admin/resume/publish/route.test.ts` | Extend existing publication guards for complete bundles, failures, conflicts and successful retry receipts. |
| `src/app/api/admin/profile/route.ts` | Allow explicit generation for a valid candidate revision while retaining live profile actions. |
| `src/app/api/admin/profile/image/route.ts` | Allow authenticated active/candidate portrait upload and preview with strict path/state checks. |
| `src/app/api/admin/profile/image/route.test.ts` | Extend active portrait guards to prepared/stale/private candidate paths. |
| `src/app/admin/page.tsx` | Load a selected candidate from a validated `replacementId` query parameter. |
| `src/app/admin/resume-editor.tsx` | Show the coordinated replacement review after upload; remove the old CV-only publication action. |
| `src/app/admin/profile-editor.tsx` | Reuse profile fields and clearly label independent live-profile editing/recovery. |
| `src/app/admin/profile-editor.test.ts` | Preserve existing contact-choice tests and cover photo/field prefill through the shared fields. |
| `src/app/admin/resume-download.tsx` | Explain that replacement consent is reviewed before activation; retain separate live revocation controls. |
| `src/app/admin/ingestion-history.tsx` | Add a review/resume link for prepared candidates without activating them. |
| `src/app/(portfolio)/sections.ts` | Request-cache the consistent release read and preserve the existing `readPortfolio()` interface. |
| `src/app/(portfolio)/layout.tsx` | Use that shared release for navigation, profile identity and download visibility. |
| `src/app/(portfolio)/layout.test.ts` | Extend current visibility tests to ensure one matching release supplies profile/download state. |
| `src/app/api/resume/download/route.ts` | Obtain name/title and consent from one release snapshot; retain the final active-consent recheck. |
| `src/app/api/resume/download/route.test.ts` | Preserve original-byte/filename/privacy checks and exercise replacement consistency. |
| `src/app/api/admin/resume/download/route.test.ts` | Verify existing live consent changes continue to reject stale IDs after replacement. |
| `src/app/admin/resume-download.test.ts` | Preserve current consent UI behavior while updating replacement instructions if assertions require it. |
| `.github/workflows/ci.yml` | Run the new rollback-only SQL checks after applying the full migration chain. |
| `README.md` | Document the coordinated local review and publication sequence. |
| `supabase/README.md` | Document additive schema changes, draft privacy, concurrency and activation/rollback guarantees. |

**Total: 11 creates and 26 modifications**, including the plan document. No deletions. Temporary local rehearsal fixtures are kept outside the repository and are not product code.

## Shared interfaces

`replacement.ts` exports:

- `PortraitChoice = { mode: "keep" } | { mode: "upload"; path: string } | { mode: "none" }`.
- `ReplacementDraft`: ingestion ID, filename, expected active ID, revision, review hash, contents/metadata, editable profile, contact approval, portrait choice, original-PDF approval, claim/status and optional receipt. The server supplies the kept-photo reference; the client cannot choose an arbitrary source path.
- `ReplacementEdit`: expected revision plus the exact candidate contents, profile/contact choice, portrait choice and boolean PDF approval.
- `ReplacementReceipt`: ingestion ID, reviewed revision/hash, chunk count, profile status, PDF approval and `isCurrent`.
- `initializeResumeReplacement(id: string, signal?: AbortSignal): Promise<ReplacementDraft>`.
- `readResumeReplacement(id: string, signal?: AbortSignal): Promise<ReplacementDraft>`.
- `saveResumeReplacement(id: string, edit: ReplacementEdit, signal?: AbortSignal): Promise<ReplacementDraft>`.
- `publishResumeReplacement(id: string, revision: number, reviewHash: string, signal: AbortSignal): Promise<ReplacementReceipt | { status: "publishing" }>`.
- `prepareReplacementPortrait(draft: ReplacementDraft, signal: AbortSignal): Promise<string | null>`.

`release.ts` exports `PortfolioRelease = { state: ActivePortfolioProfile; download: ActiveResumeDownload | null }` and `readActivePortfolioRelease(signal?: AbortSignal): Promise<PortfolioRelease>`. Reject inconsistent ingestion IDs or invalid nested states. Keep storage paths server-side.

The reusable fields export `ProfileFields` with controlled `value`, `onChange`, portrait-upload callback and explicit pending/disabled state. Use the existing draft/profile types, with separate contact approval and portrait choice. Client code imports server-owned types with type-only imports; it does not import server-only readers or credentials.

The existing publication route accepts only `{ ingestionId, revision, reviewHash }`; full candidate material comes from the saved private draft. The draft route accepts GET `?ingestionId=...` and POST `{ ingestionId, ...ReplacementEdit }`. The optional generation request adds the candidate revision and validates it before and after generation.

RPC parameter contract: initialization/read take `p_ingestion_id`; save takes that ID, `p_expected_revision`, `p_contents`, `p_profile`, `p_contact_approved`, `p_portrait_choice` and `p_download_approved`. Claim takes the ID, `p_revision` and `p_review_hash`, returning a lease token, in-progress status or receipt. Claim release takes the ID, `p_lease_token` and a safe `p_error_summary`. Activation takes the ID, revision, review hash, lease token, `p_embeddings` and the server-prepared `p_portrait_path`. The public release read takes no parameters and returns `{state, download}`. Use UUIDs for IDs/tokens, bigint for revision, JSONB for structured payloads and text for encoded hashes/paths. Every RPC remains service-only.

## Review focus

1. A live profile/contact/photo/consent edit during review, even with the same CV ID, makes the replacement stale — Task 1 SQL and Task 2 orchestration guards.
2. An activation error after chunks move must roll back profile, PDF consent and active chunks together — Task 1 forced-failure SQL fixture.
3. An interrupted success or two concurrent publish requests must not silently repeat provider work or reactivate an old release — Tasks 1–2 claim/receipt guards.
4. A second editor changes the candidate while another generates or publishes — Tasks 2–4 revision checks and local rehearsal.
5. Initial publication, no-photo/contact-off/download-off choices and already-pending profile recovery must still work — Tasks 1, 4 and 6.

## Task 1: Private drafts and atomic database activation

Files: new migration, new SQL checks and CI workflow.

Interfaces: service-only `initialize_resume_replacement`, `read_resume_replacement`, `save_resume_replacement`, `claim_resume_replacement`, `release_resume_replacement_claim`, `publish_resume_replacement` and stable `read_active_portfolio_release` RPCs.

- [x] Write rollback-only SQL cases for initial publication, prepared replacement leaving the live release untouched, full activation, consent/contact off and keeping/replacing/removing the portrait. Run against a disposable database before the migration; expect missing new RPC failures.
- [x] Add the private draft table keyed to ingestion ID. Store revision, server-computed live-state fingerprint, reviewed content hash, profile/contact/portrait/PDF choices, a 90-second publication lease and a successful receipt. Use service-only privileges and RLS.
- [x] Initialize only eligible prepared ingestions with a matching expected active ID. Seed profile/contact/photo from the current approved state; set PDF consent to false. Return blank profile fields for first publication. Read legacy prepared attempts safely: initialize only when still fresh, otherwise return conflict.
- [x] Save with optimistic revision checks. Recompute canonical review hash from stored JSON, contents and choices. Reject stale live snapshots and active publication leases. Never accept a caller-supplied hash as proof of review.
- [x] Claim a saved review atomically. Return an existing matching receipt first; return `publishing` for an unexpired claim. An expired claim permits an explicit new attempt, never an automatic provider retry. A lease token is required for final activation/release.
- [x] Activate under the same resume/profile/consent publication lock. Recheck live fingerprint, revision, review hash, lease, valid profile/contact/photo choices and embeddings. Call existing low-level publication operations within the outer transaction and record the receipt only on success.
- [x] Extend SQL checks to force an error after low-level chunk movement and assert the previous live profile/chunks/consent remain unchanged. Exercise changed live profile/consent, competing draft revision, mismatched vectors, duplicate activation, successful receipt after a later replacement, and anonymous/authenticated privilege denial.
- [x] Run the migration chain and SQL file in a disposable database. Expected: all assertions pass and fixture transaction rolls back. Add the same SQL command after CI migration reset using the disposable database container; no hosted credentials.
- [x] Commit the migration, SQL guards and CI hook with a neutral task-specific message.

## Task 2: Complete replacement service and protected APIs

Files: replacement library/tests, draft route/tests, prepare helper, publish route and existing publication tests.

Consumes Task 1 RPCs; produces the shared TypeScript interfaces above.

- [x] Add failing tests: incomplete legacy publish request is rejected before embedding; private candidate text is rejected; stored revision is authoritative; stale/conflicting review causes no provider dispatch; a matching completed receipt returns without re-embedding; an in-progress claim returns status without another provider request.
- [x] Implement strict DTO parsing, existing profile/content validation, 64 KiB candidate profile limit and 512 KiB bounded review/publication requests. Enforce ID, revision and hash shape checks, then authoritative server/database checks. Treat database failures as availability errors, never permission to proceed.
- [x] Initialize a private replacement after existing preparation succeeds and return it with the upload response. If initialization fails, keep the live release untouched and report an actionable preparation error; do not mark the candidate published.
- [x] Implement authenticated draft GET/save POST with the existing admin guard, origin checks and operation limits. Use existing bounded preparation/publication buckets; do not add an unbounded draft-write path.
- [x] Update the publish route to validate/read/claim the exact saved review, prepare assets, create embeddings through the existing guarded helper and finalize once. Propagate the existing 50-second signal throughout. A 202-style `publishing` response permits bounded status checks, not another provider attempt.
- [x] Add failing storage/provider tests: kept-photo read/copy failure, upload path from another candidate, provider denial, abort and final transaction conflict all leave live publication untouched. Release only the matching claim on known failure; report uncertain final status without silently embedding again.
- [x] Implement portrait preparation from the server-recorded approved source or candidate upload. Keep a copied asset in a candidate path for retries. Confirm expected source PDF/portrait metadata exists before activation; staged assets remain private.
- [x] Run replacement, draft-route and publication tests. Expected: all pass, including existing privacy/authentication guards. Commit the service and API integration.

## Task 3: Candidate portrait and optional profile generation

Files: portrait route/tests, profile route/new boundary tests, portfolio draft helper.

- [x] Add failing cases: candidate portrait upload/preview requires an authenticated, fresh prepared replacement; arbitrary paths and stale drafts are denied; live portrait behavior remains valid; no public route serves a candidate portrait.
- [x] Extend portrait POST/GET to classify active versus eligible prepared ingestion using replacement state. Preserve existing 4 MiB, 16-megapixel, single-image and image-conversion limits. Accept keep only through the service's approved-source copy, never arbitrary client paths.
- [x] Add failing optional-generation cases: explicit candidate request reads candidate sanitized chunks, not live chunks; changed candidate revision or live state rejects results; existing live-profile actions still work.
- [x] Extend `generatePortfolioDraft(ingestionId, signal, source = "published")` with a validated prepared source. Use the shared configured chat provider with `maxRetries: 0`. Keep the existing 4,096-output-token cap, impose a 64,000-byte sanitized source limit, and refuse oversized optional generation with a manual-editing message instead of silently omitting evidence.
- [x] Validate the candidate revision before and after generation. Return a generated draft for review; never publish it. Do not overwrite newer editor state with an obsolete generation result.
- [x] Run candidate portrait/profile boundary tests plus existing shared-provider guards. Expected: no external model calls in automated checks. Commit.

## Task 4: Coordinated review interface and resume-after-reload

Files: profile fields, replacement editor, existing resume/profile editors, admin page, ingestion history, download instructions and related existing UI tests.

- [x] Extract controlled profile/contact/photo fields while keeping existing public-contact persistence tests green. Extend those tests to confirm saved photo/name/title values survive the extraction.
- [x] Replace the CV-only publish action with a candidate review containing reviewed chunks, editable profile fields, keep/replace/none photo choice and explicit original-PDF consent. Clearly distinguish this candidate from independent current-live controls.
- [x] Implement save-before-publish behavior. Edits make the current saved review dirty; publication is disabled until the exact visible values are saved/validated. Show the filename implied by the reviewed name/title and explain that original PDF bytes include original contact details.
- [x] Optional generation and portrait upload only update candidate fields. Show a stale review error rather than merging changed live settings silently. Keep profile/contact choices independent of PDF consent.
- [x] Read the selected candidate from `/admin?replacementId=...` after validating the UUID. Preserve the draft through refresh and link prepared history entries back to review. A stale/legacy candidate gets a re-prepare instruction, not a blank editable replacement.
- [x] Preserve the standalone live-profile editor for existing edits and recovery of a currently pending profile. Do not automatically copy or publish an older profile during migration. Update download help text to explain consent is decided before replacement activation.
- [x] Locally check candidate save/reload and dirty/saved publication state. Exercise first publication, generation error/manual editing and a competing editor in the single isolated rehearsal in Task 6. Expected: no changes to public content until final activation. Commit.

## Task 5: Consistent public release and original PDF delivery

Files: release library, profile/download parsers, request-cached section reader, layout/tests and download route/tests.

- [ ] Extend current layout/download tests with one release containing matching profile and PDF IDs. Assert navigation uses that release rather than two independently read snapshots, preserves download-off and derives the filename from the reviewed name/title.
- [ ] Factor strict existing state parsers into exported functions. Implement `readActivePortfolioRelease()` using the single stable RPC. Reject invalid or mismatched states without exposing a PDF or candidate data.
- [ ] Add `readPortfolioRelease = cache(...)` in the section helper; retain `readPortfolio()` as the shared state's compatibility accessor for home/section pages. Make layout use the same cached release for navigation, title and consent.
- [ ] Make PDF delivery read the coherent release, preserve the exact original bytes and retain the final active-ID/path/consent recheck. Keep existing stale-link, withdrawn-consent and safe filename guards. Do not broaden public portrait access to old or candidate paths.
- [ ] Run existing layout, download, portrait and consent tests. Expected: legacy pending profiles remain safe; new complete activation has a matching approved profile and descriptive filename. Commit.

## Task 6: One local rehearsal, documentation and review PR

Files: root/database README files and this plan's verification checklist.

- [ ] Run the complete test suite, lint, typecheck, build, full migration chain and replacement SQL checks. Use an isolated local database/stack; never reset the owner's existing development database.
- [ ] Run one browser rehearsal with synthetic old/new CVs, a synthetic portrait and a temporary local-only provider stub. Use a fake provider key, loopback application/database addresses and an explicit guard against real provider dispatch. No rehearsal switch is added to production code.
- [ ] Rehearse: initial complete publication; replacement review while old site remains live; save/reload; keep/replace/none photo; download/contact on/off; a failed provider attempt; and final complete replacement. Check public pages, image, original file bytes, descriptive filename and chat evidence version. Include a stale-review attempt and verify no partial switch.
- [ ] Use the current user's real PDF only for local extraction if needed; do not send it to a provider or repeat the five-CV retrieval evaluation. Keep all test fixtures and screenshots local. Record any blocked verification honestly.
- [ ] Update local setup/review instructions, draft privacy and failure semantics in the README files. Document that current production remains unchanged and that any recovery/rollout needs a separate review decision.
- [ ] Complete one independent whole-branch review and address concrete important findings with focused regression checks. Do not open repeated speculative evaluation cycles.
- [ ] Commit/push the feature branch and open one PR with verification evidence, known limitations and linked work items. Keep main unmodified; the user tests and merges. Stop before production changes.

## Self-review checklist

- [x] All approved design requirements map to a task above.
- [x] Draft IDs/revisions/hashes and public release types match across SQL, services, APIs and UI.
- [x] Each review-focus failure is covered by a named SQL/service/UI check.
- [x] Existing live edit/recovery routes remain supported; no CV-only replacement publication path remains.
- [x] No new dependencies, provider retries, mandatory generation calls or production test hooks.
- [x] Final file list and implementation delegation approved before execution.

## Approved scope addition: View CV links

The user approved changing both existing CV links to browser viewing, using the existing consent-protected PDF endpoint. No embedded viewer or new dependency. Browser preferences may still cause a download.

Files: portfolio layout, administration resume-download component, PDF route, and their three existing test files.

- [x] Update existing tests to require `View CV` / `View approved CV`, `target="_blank"`, `rel="noopener noreferrer"`, no download attribute, and inline PDF disposition with the existing descriptive filename. Run the three files and observe the old attachment behavior fail.
- [x] Update the two links and change the PDF disposition to inline. Preserve exact original bytes, consent checks, rate limits, filename sanitization and no-store headers.
- [x] Run the full suite, lint and type checking; commit this addition on the existing replacement feature branch. Include it in the planned review PR.
