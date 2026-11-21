# Staged resume replacement

Status: written design approved by the user. Implementation awaits final plan/file-list approval and delegation.

Implementation plan: `docs/superpowers/plans/2026-11-21-staged-resume-replacement.md`.

## Approved intent

Replace a CV as one complete, reviewed update. Keep the existing approved
portfolio available while its replacement is prepared. The new resume,
profile, portrait choice and original-PDF download consent become live together.
Implement and verify locally, then submit a review PR. Production changes need
separate approval after local review.

The user approved the goal, staged replacement architecture, four components
and data flow in the conversation. This document makes the remaining engineering
choices explicit for approval before an implementation plan is written.

## Existing behavior and reproduced failure

Resume preparation is already private. Publication immediately replaces the
active chunks. Public profile lookup joins that active ingestion to a profile
with the same ingestion ID. A replacement has no matching profile, so the public
pages enter `profile_pending`. Portrait upload and publication also require an
active-ingestion path. New ingestions default to download consent disabled, and
the descriptive download filename needs the matching approved profile.

A rollback-only local reproduction confirmed all four effects. The old profile
is retained but no longer selected. Separate profile/photo/download approval
restores readiness. Thirty-eight existing related checks passed; no production
changes were made during this investigation.

## Approaches considered

1. **Staged replacement with atomic activation — selected.** Review all candidate
   content before changing the live version. More coordination is required, but
   publication cannot leave the site waiting for later profile approval.
2. **Warnings around separate publication steps.** Smaller change, but still
   permits a partially updated public site. It does not meet the approved goal.

Automatically granting old approvals to new content was excluded. The owner must
review the new text and explicitly decide whether to expose the new original PDF.

## Components and data flow

1. Upload the original PDF through the existing protected preparation route.
   Extract and redact text locally into an unpublished candidate. No model call
   is required for preparation.
2. Initialize a persisted replacement draft from the current approved profile and
   portrait. Copying fields is a starting point for review, not publication.
   Original-PDF download consent starts disabled for every candidate.
3. Review and save the candidate chunks, profile fields, contact disclosure,
   portrait choice and PDF download choice in the replacement editor.
4. On **Publish replacement**, validate the exact saved revision and current live
   state. Prepare any required portrait asset and embeddings while the old version
   remains active. Reuse the shared request budgets; no hidden model retry or
   additional mandatory profile-generation call is introduced.
5. One database transaction validates the candidate again, publishes the reviewed
   chunks, stores its approved profile, sets its reviewed PDF consent and records
   completion. Every public reader observes a committed old or new release.
6. Any validation, storage, embedding or transaction failure leaves the old live
   version unchanged. A stale review is rejected rather than silently rebased.

## Private draft state

Proposed implementation choice: add a service-only replacement-draft table keyed
by the existing prepared ingestion. Reuse prepared chunks and private PDF storage.
The record contains:

- A revision and the expected active ingestion.
- A server-computed fingerprint of the live profile, portrait and PDF consent at
  initialization. Changes to those live settings invalidate the review as well
  as a different active ingestion.
- The candidate profile, contact approval, portrait choice and download approval.
- A fingerprint of the exact reviewed payload and publication receipt for safe
  status checks after an interrupted response.

All draft writes use an expected revision. Saving candidate edits invalidates the
previous review fingerprint. Final submission identifies the exact saved revision
and reviewed payload; a competing edit returns a conflict before provider work
when detectable. The transaction repeats these checks after external work.

The current published profile and download settings remain editable separately.
The replacement interface must clearly distinguish those live controls from the
candidate controls. Live edits make an open replacement stale.

First publication follows the same path with an empty profile draft when no
approved profile exists. A name and valid reviewed profile are required before
activation. Already-pending profiles remain recoverable through the existing
protected profile publication flow; migration does not approve old content.

## Profile and portrait review

The replacement editor starts from existing approved fields, including the public
contact choice, and requires review before activation. Turning off public contact
omits it from the published candidate. Existing profile validation remains in force.

The portrait choices are **keep current**, **replace**, or **none**. Keeping the
current portrait prepares a private copy under the candidate ingestion path,
preserving current ownership/path validation. Uploading a replacement uses the
existing image limits and conversion. No model call is needed for either choice.
No public endpoint exposes candidate images; the authenticated editor can preview
only allowed active/candidate paths. Validate the prepared image exists before
activation. Failure to prepare it blocks publication without affecting the live
portrait. Choosing none is an explicit valid decision.

Generating a fresh profile is optional. It reads the candidate's sanitized chunks,
never the old live chunks. The existing shared guarded provider must be used for
this optional request too. Preserve a bounded profile-generation payload/output;
the 400-token chat-answer cap is not the profile-generation cap. Manual editing and
retaining reviewed existing content remain available without generation.

## Atomic activation and compatibility

Use an additive migration and a new service-only activation RPC. Serialize it with
the same publication lock used by profile and consent updates. Within that one
transaction, require:

- A valid prepared candidate, expected live-state fingerprint and saved revision.
- Exact reviewed content and one valid vector per reviewed chunk.
- A valid approved profile and contact decision.
- A permitted candidate portrait path, or an explicit no-photo choice.
- A boolean download choice for this candidate, defaulting to false.

The RPC can compose existing low-level publication operations within its outer
transaction. No public/admin HTTP path may continue switching the CV alone for a
replacement. Update the existing publish endpoint to require the complete reviewed
replacement; reject incomplete legacy requests before embedding.

An identical retry after successful activation returns the recorded receipt without
embedding again. A different payload for an already completed candidate is a conflict.
If status cannot be determined, report uncertainty and allow a status check; never
silently dispatch another provider request. Do not promise free retries for failures
that occurred before any publication receipt was recorded.

Private staging uploads may remain after an unsuccessful attempt. They must never
be exposed or used to delete the current live assets. Automatic storage cleanup is
outside this change unless required to safely release a task-owned temporary file.

## Public reads and download filename

The new approved profile supplies the name/title for the original PDF filename in
the same activation that makes that PDF current. Keep original PDF bytes unchanged.
Public contact sanitization never rewrites the downloadable source file.

Proposed implementation choice: supply public navigation/profile/download metadata
from one request-cached release read so a request crossing activation cannot combine
two independent snapshots and temporarily hide the download button. Download delivery
still rechecks the active version and consent before releasing bytes.

The guarantee is no intermediate `profile_pending` state during successful replacement.
It does not make old browser pages or separate HTTP requests a single transaction.
Existing stale-link and consent-revocation protections remain; no blanket access to
previous PDFs or portraits is added.

## Security and scope

- Retain session authentication, origin checks, operation-specific rate limits,
  redaction, instruction filtering, bounded bodies and service-only database access.
- Review hashes and state fingerprints are computed server-side; do not trust
  client-provided approval flags to bypass existing field/path validation.
- Keep original-PDF consent separate from public contact consent. A final publish
  confirms the visible new-file choice; previous download consent is not inherited.
- No new dependency, provider, billing API, paid fallback or model runtime.
- No automatic production repair, profile publication, migration or deployment.
- Do not turn this into another retrieval evaluation project.

## Proposed implementation areas

These are areas for the subsequent exact file plan, not permission to implement:

- Add a replacement-state library, protected draft route and additive SQL migration.
- Extend preparation to initialize the draft and publication to activate the full bundle.
- Reuse profile fields in the replacement review; preserve separate live profile editing.
- Extend portrait handling and optional generation to a validated prepared candidate.
- Read public release metadata consistently and preserve download privacy checks.
- Add only essential failure, stale-state, atomicity and replacement-flow guards; extend
  relevant existing tests rather than duplicating them.
- Document the local replacement rehearsal and rollout requirements.

## Verification and completion

Use synthetic local data and a disposable database or rollback-only fixtures. Prove:

1. Initial publication and a complete replacement both yield an approved profile,
   correct photo choice and a descriptive original-PDF filename.
2. While reviewing a replacement, the existing profile, portrait, download choice,
   filename and chat evidence remain current.
3. Validation, image preparation, provider denial/failure and transaction failure do
   not change any live part. An identical successful retry does not re-embed.
4. A changed live CV/profile/consent or candidate revision blocks stale activation.
5. Keeping/replacing/removing a photo works; candidates stay private. Download on/off
   and public contact on/off are respected independently.
6. A fresh public page after activation shows the full approved replacement and the
   intended navigation/download state. Existing stale-link protection remains intact.

Run focused checks, the repository's required quality checks and one complete local
replacement rehearsal. Submit one PR with results and local review instructions.
The user reviews and merges. Production rollout remains a separate decision.
