# Conversational retrieval and grounded suggestions

Approved 21 November 2026.

FINAL DELIVERY PROPOSAL — FREE-ALLOWANCE DESIGN
21 November 2026

This revision replaces the earlier three-generation-call design. No application
implementation has started. Approval below covers implementation and one review PR,
not production migrations, billing changes, deployment or resume republication.

Hard constraints
- Use only the existing provider's Free Tier allowance. No paid fallback, paid
  reranking API, new inference host, billing upgrade or API-key rotation.
- At most ONE generative call per submitted question: answer and optional suggestions
  together. No generative query-rewriting or reranking calls.
- Query embeddings remain a separate API request, as in the current application.
  Preparing/publishing new resume chunks also uses embedding allowance.
- A single call can still consume more tokens. Keep strict prompt/history/context
  limits and the existing 400-output-token maximum; do not promise unlimited traffic
  or identical token use. Cache hits may avoid generation.

Goal
Deliver context-aware search, hybrid retrieval, deterministic reranking and relevant
suggested questions in one coordinated PR. Correct reading-order/job-boundary defects
that assign facts to the wrong employer. Retain TypeScript, the existing PDF library,
database and configured provider. No new dependency or model runtime is planned.

Selected architecture
1. Conversation-aware retrieval in code
   Compose a bounded search representation from the current question and relevant
   recent conversation, preserving the current question separately for answering.
   Weight current terms above older history, limit history size and remove duplicate
   search terms. History is untrusted search context, never resume evidence.
   Direct first-turn search uses the original question. No language-model rewrite.
   This is less flexible at interpreting ambiguous references than a model rewriter;
   do not claim it is semantically equivalent or add question-specific answer rules.

2. Hybrid candidates
   Use native PostgreSQL full-text ranking plus existing vector search, merged using
   Reciprocal Rank Fusion. Native PostgreSQL ranking is not BM25. Filter to the active
   published/reviewed resume before applying limits. Do not reject a useful lexical
   candidate solely because it is below the old vector-only 0.65 cutoff.

3. Deterministic reranking
   Reorder a bounded merged candidate set using the fused ranks, exact name/phrase
   matches, title/section relevance and proximity of query terms within complete
   entries. Deduplicate overlaps and select at most five whole chunks under a context
   budget. Preserve traceable score components for admin diagnostics. This is ranking
   in code, not a neural cross-encoder and not a claimed substitute in accuracy.
   A hosted or locally run cross-encoder was considered; its service/CPU/memory costs
   and deployment footprint do not fit this delivery's free-allowance constraint.

4. One structured answer-generation call
   Send the original question, bounded history and selected evidence. Return a brief
   answer plus zero to two relevant follow-up questions. Require internal evidence IDs
   and supporting excerpts. Validate evidence membership, verbatim support, safety,
   duplicates and entity/time scope where structured job context permits checking.
   Suppress ambiguous questions rather than showing unrelated starter fallbacks.
   Keep a valid safe answer when suggestion fields fail validation. Mechanical checks
   are guards, not proof of semantic entailment; the fixed cases verify observed
   failure classes. Retain starter questions before a conversation begins.

5. Quota protection
   Put request admission in the shared provider transport so it covers public chat,
   admin testing, query embeddings and publication embeddings. Use database-backed
   atomic counters shared across instances, with separate generation/embedding model
   request budgets per minute and per provider day. Provider days follow the documented
   Pacific reset timezone. Do not rely only on per-IP visitor limits or process memory.
   Use explicit configured budgets no higher than the project's verified active limits;
   do not invent numeric Free Tier quotas. Require valid budgets before public rollout.
   Reserve a request immediately before dispatch and count failures conservatively.
   Disable hidden automatic model retries; on provider quota errors record a shared
   cooldown and return a clear availability message. Do not send repeated retries or
   switch to a paid model. Bound inputs/outputs and record actual token usage where
   returned; provider token limits remain authoritative. No extra token-counting API
   call per visitor turn is introduced. Other apps using the same provider project can
   consume its quota outside our counters, so provider throttling must still be handled.
   Confirm in the provider console that the deployed key's project and selected models
   are eligible for Free Tier before public rollout. An application flag/counter alone
   cannot prove the provider's billing tier. Do not alter billing automatically.

Bounds and failures
- Initial engineering bounds: at most 20 hybrid candidates and five final chunks.
  Whole-chunk context and total prompt/history sizes are explicitly capped; generation
  output remains capped at 400 tokens. These are starting bounds, not an optimality claim.
- Keep the current 25-second end-to-end deadline. Database/query failures and exhausted
  quotas are availability errors, not claims that the CV lacks the requested fact.
- The admin test-chat route uses the same search/ranking path. Preserve its current
  answer/chunks/active-resume response fields and add optional query/rank diagnostics.
  Existing vector-threshold overrides remain vector controls, not a universal hybrid
  or neural confidence threshold. Remove the narrow duration-question retry.
- Cache the validated answer/suggestion bundle in the existing text payload storage
  as JSON with a new cache-policy revision and current evidence scope. Validate reads;
  old-policy entries miss. Retain existing narrow eligibility/history bypass. Do not
  enable production semantic caching automatically as part of this PR.

Job context and reviewed publication
Use existing PDF text-item geometry where reading order is clear, while retaining
useful paragraph/list structure. Normalize spaced headings and keep role/employer/date
blocks with responsibilities. Repeat entry identity when long jobs must be split.
Preserve source pages and avoid assigning ambiguous text to an employer by proximity.
Never regenerate an already published resume automatically. Improved chunks require
preparing the source PDF, reviewing its chunks/redactions and publishing again. Existing
approved text can be indexed by the additive hybrid migration without rewriting it;
that alone does not repair its old chunk boundaries.

EXACT PROPOSED FILE LIST
Repository root: /Users/rami/Documents/Projects/rag-portfolio-starter

CREATE — 10 files
1. src/lib/chat/query.ts
   Deterministic bounded conversation search context; no generative query rewrite.
2. src/lib/chat/rerank.ts
   Deterministic candidate scoring, whole-entry context selection and diagnostics.
3. src/lib/chat/response.ts
   Shared structured response types and independent answer/suggestion validation.
4. src/lib/ai/provider.ts
   Shared provider factory/transport with quota admission, cooldown and no hidden retries.
5. src/lib/ai/usage-limits.ts
   Atomic shared model-request budget access, token usage recording and safe errors.
6. src/lib/chat/pipeline.test.ts
   Essential context/ranking/response/quota failure guards; no per-question answer catalogue.
7. supabase/migrations/20261121090000_add_hybrid_retrieval_and_usage_limits.sql
   Add full-text indexing, reviewed-resume hybrid RPCs, usage/cooldown storage and
   service-only atomic budget RPCs. Preserve existing vector RPC compatibility.
8. supabase/tests/retrieval_pipeline.sql
   Disposable-database checks for fusion, reviewed-resume isolation, bounds, service-only
   access and concurrent global request-budget admission.
9. docs/superpowers/specs/2026-11-21-retrieval-quality-design.md
   Record the final cost-constrained design and selected alternatives.
10. docs/superpowers/plans/2026-11-21-retrieval-quality.md
    Implementation steps and release checks for this one delivery.

CHANGE — 20 files
11. src/lib/resume/pdf.ts
    Improve reading order/spacing with existing text geometry and structure.
12. src/lib/resume/chunks.ts
    Preserve job identities, dates and duties; normalize section headings.
13. src/lib/ai/embeddings.ts
    Use shared provider admission for query/publication embeddings and bounded retries.
14. src/lib/chat/retrieval.ts
    Orchestrate history-aware hybrid search, deterministic reranking and safe diagnostics;
    remove the question-family-specific retry.
15. src/lib/chat/answer.ts
    One structured answer/suggestion call through the shared guarded provider; separate
    suggestion failure from safe-answer display and preserve safety/redaction checks.
16. src/lib/chat/semantic-cache.ts
    Validate and cache complete response bundles with a revised policy.
17. src/app/api/chat/route.ts
    Pass history through the shared pipeline and preserve timeout/visitor limits.
18. src/app/api/admin/test-chat/route.ts
    Use the same search path, quota guard and compatible diagnostic fields.
19. src/app/(portfolio)/visitor-chat.tsx
    Render safe server-supplied suggestions and preserve starter/answer behavior.
20. src/app/(portfolio)/chat-suggestions.ts
    Keep starters; remove obsolete keyword-based follow-up selection.
21. src/lib/resume/pdf.test.ts
22. src/lib/resume/chunks.test.ts
    Update guards for general reading-order and job-boundary failure classes.
23. src/lib/chat/retrieval.test.ts
24. src/lib/chat/answer.test.ts
25. src/app/api/chat/route.test.ts
26. src/app/api/chat/route.cache.test.ts
27. src/app/api/admin/test-chat/route.test.ts
    Update existing contracts and necessary privacy, cache, availability and budget guards.
28. .env.example
29. README.md
30. supabase/README.md
    Document model/request budgets, Free Tier verification, migration, local resume
    re-preparation, diagnostics and rollout order. Do not change secret env files.

DELETE
None. No new dependency/package change planned. No paid-service activation.

Completion contract
Create feature/retrieval-quality, track the approved work on the existing board, and
implement without another exploratory prototype or benchmark round. Run relevant
checks during implementation, then tests/lint/typecheck/build and disposable-database
migration/concurrency checks. Run the existing fixed five-CV/30-case suite once as a
final integrated release check, paced within the verified allowance. Record quota
failures separately, and never claim blocked checks passed. Fix concrete defects and
rerun affected checks rather than opening another speculative design cycle.
Arrange one code review, commit/push the branch and open one PR with clear achieved
behavior, verification results and local migration/republication instructions. The
user tests locally and merges. No direct main push, merge, production migration,
deployment or publication is included. The delivery ends with a reviewable PR and
honest check results, not a guarantee of unlimited free public capacity.
