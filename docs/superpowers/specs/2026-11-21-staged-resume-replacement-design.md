# Staged CV replacement wizard

Status: approved by the user on 2026-11-21.

## Goal

Make CV replacement a clear, step-by-step admin workflow. The owner uploads a CV, reviews and tests its extracted chunks, approves those chunks, then creates and approves the profile. The new CV and profile become public together only after both approvals.

Keep the current portfolio fully live until final activation succeeds. Implement and rehearse locally, then open one review PR. Production rollout requires separate approval.

## Approaches considered

1. **Chunk-first staged wizard — recommended.** Reveal one step at a time: upload and prepare chunks; inspect/edit and test candidate chat; approve chunks; generate/edit and approve the profile; review original-CV access; publish the complete release. This matches the owner's workflow and avoids duplicate profile forms on the initial CV screen.
2. **Separate CV and profile pages.** Simpler screens, but makes it harder to tell which candidate is active and adds navigation between related approvals.
3. **Publish chunks before profile approval.** Shorter process, but can expose an incomplete portfolio or leave the site in `profile_pending`; it breaks the requirement that the live release switches as a whole.

## User flow

1. On first visit, show the CV upload control and a **Prepare chunks** action. Do not display the full profile editor or unrelated settings inside the replacement flow.
2. Parse and redact the PDF locally. Store the candidate privately, separate from the active resume. Show extracted chunks with edit, add, remove and ordering controls.
3. Show **Test candidate chat** beside/below the candidate chunks. It explicitly uses the candidate chunks, not the current live chunks. A test is manual and uses the existing shared provider limits. It may use one embedding request and one answer-generation request. Opening the page and preparing chunks make no model requests.
4. **Approve chunks** saves and locks the exact reviewed chunk revision. Changes afterward require re-approval and invalidate any earlier profile draft tied to that revision.
5. Only after chunk approval, reveal **Update profile**. The owner can explicitly generate a profile draft from the approved candidate chunks or enter/edit profile details manually. No profile form appears earlier or is duplicated in the replacement step.
6. Review public contact separately from original-PDF access. Original-PDF consent starts off for every candidate. The owner approves the profile before proceeding.
7. Before final activation, show one concise summary: approved chunk revision, approved profile, contact choice, portrait choice if in scope, original-PDF access choice, and resulting PDF filename. **Publish replacement** activates the complete release atomically.
8. A save, validation, provider, storage or database failure leaves the currently published release unchanged and presents actionable feedback. For an uncertain final response, expose a status check and do not automatically repeat model work.

## Candidate state and activation

Retain private candidate chunks and revision/hash checks. Model the workflow explicitly with stages such as `prepared`, `chunks_approved`, `profile_draft`, `profile_approved`, and `published`, with server-side transitions and concurrency checks. Candidate chat is allowed only against the selected eligible candidate. Candidate data remains inaccessible to public readers.

Profile generation reads only the approved candidate chunks and is optional. Generated output is a draft and must be reviewed. The profile is required before final activation; the old profile is not silently copied, rebased, or published against the new CV. This avoids presenting duplicated profile fields and ensures the public profile describes the selected CV.

A valid approved profile, approved candidate chunks and their embeddings, the portrait decision, public-contact choice and new original-PDF access choice are activated in one database transaction. The deployment continues serving the old release until this succeeds. A stale live release or candidate revision blocks activation. A successful retry returns the stored receipt without embedding again.

## PDF and live consent controls

The staged wizard's original-PDF choice controls the candidate being prepared and defaults off. The existing live **View original CV** control changes consent for the currently active CV immediately and provides an essential way to revoke current public access without preparing a replacement. It is not a duplicate state: its target is the live CV, while the wizard choice targets the future CV. Keep clear labels and explanations unless a later design supplies another immediate live-revocation control.

The homepage and admin preview use the same consent-protected inline PDF route. Keep original bytes unchanged and preserve descriptive filename, no-store headers, active-ID checks and final consent recheck.

## Chat and cost

Candidate chat only runs after an explicit test action. Reuse configured Gemini models, shared database quota, existing bounded input/output tokens, no paid fallback, no automatic retries, and no billing/account lookup. Display provider/quota/configuration failure clearly without leaking credentials or provider diagnostics. Diagnose the reported `Could not prepare embeddings` failure in the local rehearsal and ensure provider admission failures are distinguishable from transport/model failures in safe user-facing feedback.

## Scope and constraints

- Keep existing admin authentication, origin protections, operation rate limits, redaction, instruction filtering, bounded request sizes, private storage and service-only database access.
- Do not change public content during preparation, chunk approval, chat testing, profile drafting or profile approval.
- Do not duplicate profile editing in the chunk-review step.
- Do not expose candidate content, PDF or portraits publicly before atomic activation.
- No new provider, paid fallback, billing check, automatic provider retry, dependency or production mutation.
- Preserve immediate revocation for the active PDF.
- One focused local rehearsal with synthetic candidates and a provider stub, full required checks, one independent branch review and one review PR. No expanding retrieval benchmarks or per-question patches.

## Verification

Using an isolated local database and loopback-only application, prove:

- First-time and replacement flows remain on the chunk step after upload; the profile step is hidden until chunk approval.
- Chunk edits/additions/removals persist, the test chat uses candidate evidence, and candidate chat is manually invoked within shared limits.
- Profile generation is explicit, uses approved candidate chunks, and never publishes without approval.
- Profile/contact/photo/PDF choices are not repeated across workflow sections. Existing live consent remains immediately revocable.
- Provider/quota denial, storage failure, stale revisions and forced transaction failure preserve the old release.
- Final activation publishes chunks, matching profile, consent and filename together. A receipt retry does not repeat embeddings.
- Reload resumes at the correct saved workflow step and never silently loses an approved review.
