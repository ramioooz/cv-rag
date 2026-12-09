# External Embedding Provider Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add Voyage as an embedding provider while preserving the existing chat and embedding providers.

**Architecture:** Add a server-side adapter for Voyage's MongoDB Atlas Embedding API and guard its HTTPS endpoint like the existing providers. Add the provider, model, 1024-dimension configuration, and encrypted key reference through a forward-only Supabase migration. Keep embeddings pending until the résumé is rebuilt and published, using the existing lifecycle.

**Tech Stack:** TypeScript, AI SDK embedding interface, Next.js route handlers, Supabase Postgres/Vault, Vitest.

**Spec:** Approved in chat on 2026-12-09: integrate the user's Voyage Model API Key as an independently configurable embedding provider.

## Global Constraints

- Keep the Voyage credential server-side in Supabase Vault.
- Require successful provider connection testing before settings can be saved.
- Preserve the currently active embedding configuration until a rebuilt résumé is published.
- Use the current Voyage 4 Lite model at 1024 dimensions; do not change the chat provider.
- Do not add UI snapshot tests; add focused coverage for provider validation, endpoint guarding, and embedding response handling.

## Review Focus

- Unexpected/malformed embedding API responses must fail closed before storage.
- The guard must reject non-HTTPS or unexpected host/path requests.
- A key saved for one embedding provider must not be reported as configured for another.
- A dimension change must retain pending-versus-active publication semantics.
- Existing provider requests, model configuration, and key cleanup must continue to work.

---

### Task 1: Add the embedding API adapter and registry support

**Files:**
- Modify: `src/lib/ai/provider-registry.ts`
- Modify: `src/lib/ai/provider.ts`
- Modify: `src/lib/ai/embeddings.ts`
- Modify: `src/lib/ai/usage-limits.ts`
- Modify: `src/lib/analytics/pricing.ts`
- Modify: `src/lib/analytics/pricing.test.ts`
- Test: `src/lib/ai/provider.test.ts`
- Test: `src/lib/ai/embeddings.test.ts`

**Interfaces:**
- Add embedding provider id `voyage`, model id `voyage-4-lite`, and supported dimension `1024`.
- Preserve the existing `embedQuery`, `embedResumeChunks`, and `testEmbeddingConfiguration` interfaces.

- [ ] Add focused tests for a valid Voyage API response, wrong vector dimension, request host/path guard, and embedding usage attribution.
- [ ] Implement Voyage request handling against `https://ai.mongodb.com/v1/embeddings`, including its input type and output dimension fields; validate response dimensions and finite nonzero values.
- [ ] Add Voyage model pricing metadata from the official model pricing source.
- [ ] Run focused provider and embedding tests.

### Task 2: Persist Voyage settings and credentials

**Files:**
- Create: `supabase/migrations/20261209120000_add_voyage_embedding_provider.sql`
- Modify: `src/lib/ai/provider-settings.ts`
- Modify: `src/lib/ai/provider-secrets.ts`
- Modify: `supabase/migrations/20261125130000_configure_embedding_models.sql` (read for matching RPC semantics; do not rewrite history)
- Modify: `supabase/migrations/20261204110000_delete_saved_provider_keys.sql` (read for key cleanup behavior; extend via new migration)

**Interfaces:**
- Keep the current provider-settings RPC payloads and secret key save/read function signatures.
- Add Voyage allowlist entries to embedding configuration, secret-reference, and provider-settings RPCs.

- [ ] Add a forward-only migration allowing Voyage model/dimension configuration and Vault-backed key references; update read/save/clear RPC behavior.
- [ ] Verify migration applies cleanly to the local Supabase database.

### Task 3: Expose Voyage in Provider Settings

**Files:**
- Modify: `src/app/admin/provider-settings.tsx`
- Modify: `src/app/api/admin/provider-settings/route.ts`
- Modify: `src/app/api/admin/provider-settings/test/route.ts`
- Modify: `src/app/api/admin/provider-settings/test/route.test.ts`

**Interfaces:**
- Add Voyage to the embedding-provider choices and configured-key state.
- Keep the existing test-then-save flow and user-facing pending rebuild message.

- [ ] Add focused API tests that reject unsupported Voyage models and dimensions and record a successful Voyage test against the selected config.
- [ ] Wire the provider name, model, dimension, and key field through the existing settings page and route.
- [ ] Run focused provider-settings tests and typecheck.

### Task 4: Document the added provider

**Files:**
- Modify: `README.md`

- [ ] Update provider setup instructions to describe the separate Voyage key, the model selection, and the required rebuild/publish after switching embedding models.
- [ ] Review the diff and commit the completed work on the feature branch.
