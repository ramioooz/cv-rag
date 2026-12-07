# Backend Request Analytics Implementation Plan

## Goal

Record public page requests and model usage from server-observed requests only. Group related requests by a rotating, keyed IP-derived identifier, retain provider/cost metrics, derive country from hosting metadata, and label local development as Localhost. Remove browser consent controls and cookie-backed visitor/session tracking while retaining a plain privacy notice.

## Files

- Create `src/proxy.ts` to capture allowlisted public GET page requests and schedule logging with `waitUntil`.
- Create `src/lib/analytics/request-identity.ts` to derive a 30-day HMAC source key and country/environment metadata.
- Create `src/app/(portfolio)/privacy/page.tsx` and update the portfolio layout with a privacy information link.
- Create a forward-only Supabase migration to remove visitor/session IDs and add page-request, source, country, and environment data; replace the analytics read function.
- Modify chat IP extraction, usage metering, the chat route, admin analytics API and dashboard, `.env.example`, `README.md`, Supabase docs, and the existing analytics SQL expectations.
- Remove consent tracker components, the browser visit endpoint, and obsolete visitor identity utilities/tests.

## Data flow

The Proxy ignores non-GETs and framework prefetches, maps only public portfolio routes, and records a page request asynchronously. Chat usage attaches the same request-derived source and country to its existing usage event. IP addresses are never persisted; source keys use a distinct HMAC namespace and 30-day rotation. Local development is tagged `LOCALHOST` without a geo lookup. The admin read function returns totals, trends, provider usage, country totals, and paginated source summaries.

## Review focus

- Requests without a configured trusted IP header remain countable but are not falsely grouped.
- Browser prefetches and static/API requests do not inflate page-request totals.
- Existing visitor/session identifiers are removed by migration, while model cost history remains.
- Local development requires no geo service or analytics opt-in.
- The privacy page discloses server-observed request metrics, HMAC grouping, country source, and retention.

## Verification

Review generated diffs and run repository lint/type checks if the installed dependencies are available. No additional analytics consent or cookie code should remain.
