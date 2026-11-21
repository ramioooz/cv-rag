# Hide Chat Without a Published Resume Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Render visitor chat only when a published portfolio exists.

**Architecture:** The home page reads the cached active portfolio state and uses its discriminated status to conditionally render `VisitorChat`. Existing portfolio content, empty-state notice, and chat API remain unchanged.

**Tech Stack:** Next.js 16, React, TypeScript, Vitest.

**Spec:** `docs/superpowers/specs/2026-11-22-hide-chat-without-published-resume-design.md`

## Global Constraints

- Hide chat for `no_resume`, `profile_pending`, and an unavailable release.
- Show chat for `published`.
- Preserve the existing empty-state notice and administration link.
- Do not change chat APIs, retrieval behavior, database schema, or production settings.

## Review Focus

- **No resume:** no chat component or its controls render.
- **Profile pending:** no chat renders until the profile is published.
- **Published release:** visitor chat remains available.
- **Release unavailable:** fail closed and omit visitor chat.
- **Published profile with no visible section cards:** still show chat because the release is published.

---

### Task 1: Gate visitor chat on published release status

**Files:**
- Modify: `src/app/(portfolio)/page.tsx`
- Create: `src/app/(portfolio)/page.test.ts`

**Interfaces:**
- Consume `readPortfolio()` from `src/app/(portfolio)/sections.ts` and inspect `portfolio?.status`.
- Preserve the existing `VisitorChat` props: `displayName` and `topics`.

- [x] **Step 1: Write regression tests** for no resume, profile pending, published with no section cards, and unavailable states. Assert chat is absent in the first, second, and fourth states, and present in the published state.
- [x] **Step 2: Run the focused test** with `npm test -- 'src/app/(portfolio)/page.test.ts'` and confirm the expectations initially fail because the page renders chat unconditionally.
- [x] **Step 3: Update the home page** to read the active portfolio state once and render `VisitorChat` only when `portfolio?.status === "published"`.
- [x] **Step 4: Run the test suite** with `npm test` and confirm it passes.
- [x] **Step 5: Run lint and type checking** with `npm run lint` and `npm run typecheck`.
- [ ] **Step 6: Commit** the page and regression test changes with a neutral descriptive message.
