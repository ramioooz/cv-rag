# Conversational Retrieval Implementation Plan

**Execution:** Complete sequentially with behavior checks before implementation and one final code review. The user approved implementation without another planning checkpoint.

**Goal:** Improve retrieved evidence and follow-up questions using code-based search/ranking and a single bounded answer-generation call.

**Architecture:** Build a bounded history-aware search query, retrieve published/reviewed hybrid candidates, deterministically rank complete entries, then generate and validate a response bundle. Apply shared per-model request budgets at the provider transport; never query billing at runtime.

**Stack:** Existing application, database, PDF and model dependencies only.

**Spec:** docs/superpowers/specs/2026-11-21-retrieval-quality-design.md

## Global constraints
- One generation call per turn; query/document embeddings are separate and guarded.
- Existing 25-second route deadline and 400-output-token cap.
- At most20 candidates and5 whole final chunks, bounded history and source payloads.
- Reviewed active resume only; no new external providers, hidden retries or paid fallback.
- Explicit model request budgets and provider-day Pacific reset; deployment tier checked once, never via a per-request billing lookup.
- No production settings, data publication, deployment or main push/merge.
- One feature branch, tracked issues, one PR; user merges.

## Interfaces
- query.ts: `buildSearchQuery(question, history?) -> { question, embeddingText, lexicalText, currentTerms, historyTerms }`.
- rerank.ts: `rankEvidence(candidates, query, limit=5) -> chunks` with bounded whole-chunk selection and traceable ranking components.
- response.ts: `ResumeResponse { answer, suggestions }`, `validateResumeResponse(input, chunks, asked?)` and `responseInstructions`; suggestion evidence remains internal.
- usage-limits.ts: `admitProviderRequest(model, signal?)`, `recordProviderCooldown(model, seconds)` and provider-usage errors; all state is database backed.
- provider.ts: shared configured provider using guarded fetch; embeddings and answers use it.
- SQL: `retrieve_hybrid_resume(query_embedding, query_text, vector_floor, candidate_count)` returns activeResumeId/candidates; budget RPCs atomically admit and record cooldown for model/minute/provider-day keys.
- retrieval.ts: existing retrieve/diagnose exports accept bounded history in options and retain chunks/embedding/threshold/limit fields, adding optional search/ranking diagnostics.
- answer.ts: generate response bundle; existing string-answer entry point remains compatible for admin tests. Public stream emits answer text and separate suggestion data.

## Review focus
1. Concurrent different visitors and server instances must not overrun a shared request budget.
2. Wrong-employer/current-role suggestions must not inherit facts from an adjoining job.
3. Missing/malformed suggestions must preserve a valid answer; cache hits must retain the same checked contract.
4. Hybrid retrieval must never return prepared/unreviewed or superseded evidence.
5. Provider quota failures are availability errors; no automatic retries, fallback or billing checks.

## Task 1: Shared database and provider admission
Files: new migration, SQL tests, usage-limits.ts, provider.ts; embeddings.ts and pipeline.test.ts.
- [x] Add failing provider-boundary guards: denied/malformed admission sends no provider request; quota response records cooldown; a permitted request sends once, without billing calls.
- [x] Add SQL checks for reviewed isolation and concurrent request admission with literal small limits.
- [x] Implement additive full-text/vector RRF RPCs and atomic model/minute/day budget RPCs with service-only privileges.
- [x] Implement guarded transport and validate required budgets; route all existing model calls through it, retries disabled.
- [x] Verify targeted checks and SQL behavior in a disposable database; commit.

## Task 2: Conversation context and deterministic selection
Files: query.ts, rerank.ts, retrieval.ts and their existing/new tests.
- [x] Add failing checks for pronoun-only follow-up context, preserving original constraints, lexical-only candidates, wrong IDs/unsafe content and bounded selection.
- [x] Implement bounded query composition, hybrid retrieval and deterministic scoring/deduplication.
- [x] Preserve diagnostic overrides and remove duration-family retry behavior.
- [x] Verify relevant query/retrieval contracts; commit.

## Task 3: Reading order and complete job entries
Files: pdf.ts, chunks.ts and existing tests.
- [x] Add failing generic split-role/date and out-of-order text-item fixtures that separate employers from duties today.
- [x] Preserve tagged lists; reconstruct clear spatial order; normalize headings and repeat complete entry headers when splitting long entries.
- [x] Verify extraction/redaction and all chunking fixtures; commit.

## Task 4: Structured response, suggestions and cache
Files: response.ts, answer.ts, semantic-cache.ts, visitor-chat.tsx, chat-suggestions.ts and existing answer/cache tests.
- [x] Add failing validation checks for invalid evidence, temporal scope, repeated questions, malformed suggestion fields and old cache policy.
- [x] Implement one structured generation call, independent answer/suggestion validation and shared budget errors.
- [x] Store validated bundles as existing cache text JSON with a new policy key; public stream emits text and safe suggestion data.
- [x] Render server suggestions; retain starters and answer/error accessibility.
- [x] Verify answer/cache/message contracts and unchanged safety guards; commit.

## Task 5: API integration and documentation
Files: public/admin routes and existing tests; README.md, .env.example, supabase/README.md.
- [x] Add/update history forwarding, shared deadline and unavailable-provider route checks.
- [x] Document limits, actual Free Tier verification, additive migration, resume re-preparation and rollout order.
- [x] Verify changed route contracts and static checks; commit.

## Task 6: Final delivery
- [x] Run test suite, lint, typecheck, build, and database checks.
- [x] Run existing fixed five-CV/30-case suite once against integrated behavior, paced within remaining allowance. Document provider blocks honestly. No new benchmark project or per-question patches.
- [x] Complete one fresh code review and fix concrete important findings with affected checks.
- [ ] Commit/push and open one PR, link actual task issues, record results and local migration/publication steps. Do not merge.

## Delivery verification

216 tests, lint and typecheck passed. Production build passed with `npm run build -- --webpack`; the default build engine was blocked from opening a worker port in the execution environment. Disposable migration checks passed, including twenty concurrent callers admitting exactly three requests under a three-request budget.

The fixed five-document run completed thirty generation cases once, plus thirty-five embedding requests. All provider responses returned 200. Manual review found all thirty answers correct, with every required evidence anchor present. This small fixed set does not establish general accuracy.

No suggestions reached the public response in the thirty cases. Positive validation/cache/stream contracts pass with synthetic data, but live suggestion usefulness remains unverified. Raw drafts were not retained; an extra diagnostic call was rejected by automatic approval review and was not executed.

One fresh branch review identified stemmed-hit loss, plain employer-line separation and unsupported employer suggestions. Each was reproduced and fixed with a failing-then-passing behavior guard. Deferred minor: malformed/truncated generation JSON still produces the safe no-information fallback rather than a format-availability error.

No account-tier API queries, production migrations, settings, publication or deployment changes were made. Local migration, four configured request budgets and resume re-preparation/review/publication are needed for testing. Check the actual provider tier and model allowance once in its console before rollout.
