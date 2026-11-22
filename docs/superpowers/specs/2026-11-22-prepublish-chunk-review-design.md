# Test Reviewed Chunks Before Publication

## Intent

For the first résumé upload, let the administrator inspect and test the exact reviewed chunks before proceeding to profile review. This keeps unapproved résumé content private and prevents publication from being the first meaningful test.

## Approved Flow

1. Prepare a résumé preview. Chunks remain editable.
2. Select **Approve reviewed text**. Validate the edited chunks, store them in private prepared storage, create their embeddings, and lock the fields.
3. Test chat searches only those prepared chunks using the same hybrid retrieval and answer generation as visitor chat.
4. **Go back** returns to editable chunks and invalidates the test approval. Reapproving unchanged text reuses its staged embeddings; changed text is re-embedded before testing.
5. **Approve** advances to a draft-only profile edit and review section.

This change stops at the profile review section. It does not publish the résumé or profile.

## Architecture

The staged workflow uses the existing private `prepared_resume_chunks` table. A server-side review API records the approved content revision and embeddings and advances a persisted review stage. A separate retrieval function searches those prepared chunks by the candidate ingestion ID; the public retrieval function remains scoped to published `resume_chunks`.

The candidate test uses an explicit admin action. Each question still embeds the query and calls the answer model. Document embeddings are created when the text is first approved and retained in prepared storage for later publication, avoiding a second document-embedding call.

## Scope

- Apply the new flow to the first-upload experience when no résumé is active.
- Keep the live portfolio unchanged throughout chunk testing and profile review.
- Keep current replacement behavior for an already-published résumé unchanged in this step.
- In profile review, allow draft generation and field editing but do not expose profile publication yet.
- Require admin authentication, current candidate/stale-state checks, private staging, existing shared provider quotas, and operation-specific rate limits.

## Approaches Considered

- **Selected: search the prepared candidate.** This tests the actual reviewed text with the production hybrid retrieval and answer path while keeping it private.
- Show the existing Test chat during preview. Rejected because it searches only the active published résumé and could test an older document.
- Publish temporarily to test. Rejected because visitors could see unapproved content and it violates the approval boundary.

## Acceptance Criteria

- Before initial chunk approval, preview chunks are editable and the testing section is absent.
- After approval, chunk fields are read-only and candidate test chat is available.
- Candidate test retrieval is hybrid and cannot return another ingestion or published résumé's chunks.
- **Go back** unlocks editing and invalidates the prior test approval.
- **Approve** advances only to the draft-only profile section; no résumé or profile is published.
- Later publication can reuse the approved prepared embeddings; unchanged text after **Go back** does not trigger duplicate embedding work.
