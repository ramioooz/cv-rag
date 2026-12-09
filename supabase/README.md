# Supabase database setup

Start with [local Supabase](../README.md#local-setup) to verify the migrations
and test uploads against a disposable database. Once local checks pass, apply
the migrations to the intended hosted project. In its dashboard, enable the Data API
and automatic row-level security (RLS), and turn off automatic exposure of new
tables.

Run the following Supabase CLI v3 commands from the repository root. This repository includes
`supabase/config.toml`, so the CLI is already initialized. Run
`npx supabase@3 init` only when setting up a repository without that file.

1. Sign in and link your hosted project. Replace `YOUR_PROJECT_REF` with
   the reference from your project's dashboard URL.

   ```sh
   npx supabase@3 login
   npx supabase@3 link --project-ref YOUR_PROJECT_REF
   ```

2. Preview the pending migrations and check that the list matches the files
   you expect to apply. The dry run lists pending files without executing
   their SQL.

   ```sh
   npx supabase@3 db push --remote --dry-run
   ```

3. Apply the migrations and verify the recorded versions. Each applied
   migration timestamp should appear in both the Local and Remote columns.

   ```sh
   npx supabase@3 db push --remote
   npx supabase@3 migration list --remote
   ```

   Open the Table Editor in the linked project to check the tables and their
   RLS settings.

Keep database changes in timestamped SQL files under `supabase/migrations/`.
To create a migration, run `npx supabase@3 migration new descriptive_name`.
Commit the migration and shared configuration. The CLI's local linking
metadata under `supabase/.temp/` is ignored by Git.

See the [Supabase CLI reference](https://supabase.com/docs/reference/cli/introduction)
for command details.

## Prepare a resume preview from private storage

The preview migration provisions the private `resumes` bucket for PDFs up to
4 MiB. To prepare an existing PDF in that bucket, send an authenticated
`POST /api/ingest` with the `x-admin-secret` header and a JSON body such as
`{"path":"imports/resume.pdf"}`. Use the object path within the bucket.

The response includes the ingestion ID, the active resume ID at preparation
time (or null), and the extracted chunks. Preparing a preview leaves the
live resume in place and makes no embedding requests.

### Resume privacy policy

Preparation processes PDF text locally. It removes recognizable email
addresses, phone numbers, street addresses, labeled birth dates, and
personal identification numbers before creating preview chunks. It keeps
professional names, roles, employers, skills, credentials, and employment
or education dates. Chunk metadata is limited to the detected section, page
number, and derived slug. The source PDF stays in private storage.

Pattern matching can miss unfamiliar labels, non-English addresses, unusual
obfuscation, and text split across PDF pages or columns. It can also flag
professional text that resembles an identifier. Review the preview before
publishing, and use a source PDF with private information removed whenever
possible.

The admin preview lists automatically flagged categories and lets you correct
the text before you approve publication. Publication embeds and stores that
same text. Prepare the PDF again if its preview predates the review migration
or if another resume was published while you were reviewing it.

Chat retrieval skips resumes published before the review requirement. Reprepare
and approve an older resume to make it searchable. The chat connection uses the
stream protocol, but holds answer text until a complete answer passes the
local privacy check. This catches recognizable details split across provider
events at the cost of waiting longer for the first visible text.

### Instruction-like text in PDFs and chat

Preparation rejects recognizable attempts to override or extract model
instructions, including patterns split across extracted PDF lines. The same
check applies to edited preview text and chat messages. If a legitimate
document or question triggers the filter, remove quoted attack examples from
the PDF or rephrase the question. An upload rejection leaves the active
resume available. These rules cover common patterns and can miss paraphrases,
encodings, and other languages.

The filter also checks one layer of percent encoding and bounded Base64
tokens for known override patterns. Chat withholds recognizable private
details and copies of its instruction lines before releasing answer text.
These checks cannot reliably detect arbitrary encodings, paraphrased leaks,
or every misleading answer.

## Semantic cache policy

The retrieval migration adds a full-text index, hybrid candidate RPC and
service-only shared provider usage/cooldown tables. Apply it before running
the updated application. Check the four required model budgets described in
the main README; without them publication embeddings and chat fail closed.
Provider admission is serialized per model. Minute and Pacific-day request
counters are shared by every deployment using this database. Token counts
are observational and do not enforce a shared tokens-per-minute limit.

Reprepare and review the source PDF to obtain the new spatial reading order
and complete job headers. Publishing replaces the active resume through the
existing reviewed publication transaction. The migration does not republish
documents or alter the existing active resume.

Cache policy revision 2 stores validated answer/suggestion bundles as JSON
in the existing answer column. Old text entries miss under the new policy.
Hits must pass response-shape and privacy checks; evidence and publication
scope still apply. Suggestions are generated with the answer, never through
an additional generation request. Invalid suggestions are discarded while
preserving a safe answer. Quote checks reduce unsupported suggestions but
cannot establish complete semantic entailment.

Only cache first-turn questions that match an explicit portfolio-wide intent,
such as a skills overview, project overview, education overview, or
certification overview. Keep those intents separate. Bypass follow-ups,
questions with person or technology qualifiers, date ranges, comparisons,
negation, requests for private information, and unrecognized wording. This
keeps a broad skills answer from being reused for a question about a specific
certification or duration of experience.

Check request validation and rate limits first. Use the same sanitized query
embedding for retrieval and semantic lookup. A hit must have the same intent,
reviewed resume ID, ordered evidence chunk IDs, and policy key, and meet a
cosine-similarity floor. Start calibration at 0.95. Enable reuse only after
equivalent and deceptively similar question pairs have been checked. A miss
continues through normal retrieval and generation. Store only safe completed
answers supported by evidence. Check an answer again before serving a hit.

Use a server-only table for embeddings, answers, intent and version keys, and
creation and last-access times. Keep raw questions and client identifiers out
of the cache. The policy key covers both model IDs, prompt, redaction and
security rules, the retrieval threshold and chunk limit, and cache eligibility
rules. Check the active publication again inside the database write transaction
so a late response cannot repopulate an obsolete resume version.

Start with a configurable global limit of 1,000 entries. Serialize writes and
eviction in the database, remove obsolete rows first, then evict the least
recently used entries. A hit updates last access without inserting another
wording variant. There is no time-based expiry in the initial policy. Expiry
could limit retention further, while the version checks and capacity limit
already cover correctness and growth. One thousand 768-dimensional float32
vectors alone are about 2.93 MiB, before row, index, and answer overhead.

The cache runs only when `SEMANTIC_CACHE_ENABLED=true`. Use
`SEMANTIC_CACHE_MIN_SIMILARITY` to set the cosine floor (default 0.95) and
`SEMANTIC_CACHE_CAPACITY` to set the global row limit (default 1,000).
Keep reuse disabled in visitor environments until calibration is verified.
Update the policy revision in `src/lib/chat/semantic-cache.ts` when redaction,
security rules, or prompt construction changes.
Run cache-enabled instances against a given database with the same cache
policy and capacity. When changing either, disable the cache and drain
in-flight requests from the old deployment before enabling the new settings.
Lookups check the policy key, while writes remove rows from other policies.

A hit saves a generation call. It still performs query embedding and
resume retrieval to validate the evidence. Savings depend on token use,
model pricing, and the eligible hit rate. See
[Google's model schedule](https://ai.google.dev/gemini-api/docs/deprecations?hl=en)
and [pricing](https://ai.google.dev/gemini-api/docs/pricing).

## Scheduled maintenance

The deployment exposes `POST /api/maintenance/prune-rate-limits`. Set a separate
`KEEP_ALIVE_SECRET` in its server environment. An authorized request performs
database activity and deletes rate-limit records older than
`RATE_LIMIT_RETENTION_DAYS` (default 7, whole days from 1 to 365). It returns
the number of deleted records. The same request deletes portfolio analytics
events older than `ANALYTICS_RETENTION_DAYS` (default 90, whole days from 1 to
365) and returns `analyticsDeleted`. Keep this secret separate from admin
credentials.

The analytics event table stores an event category, an allowlisted page
category, an optional keyed IP-derived source, country/environment metadata,
and optional provider outcome and token counts. It does not store raw IP
addresses, cookies, session IDs, full user-agent strings, visitor questions,
or response content. Source keys rotate every 30 days. Local development uses
the `LOCALHOST` country/environment label without a geo lookup. Only the service
role may read or write the table. The migrations create storage, retention,
server-side page-request logging, provider metering, and the administrator read
function.

The service-role-only `read_portfolio_analytics` database function returns
summary totals, zero-filled trends, provider/model totals, country totals, and
paginated IP-source summaries without returning source keys. The admin read
endpoint accepts `from` and `to` as inclusive UTC dates, optional `page`,
`activity`, and `country` filters, and `limit`/`offset` pagination. A 31-day or
shorter range uses daily buckets; longer ranges use monthly buckets. The maximum
query range is 90 UTC days, matching event retention. Estimates with missing
token counts or unknown prices remain null, with a separate count showing how
many costs are unknown.

## Usage estimates

Provider calls now write one event per reported successful request, upstream
transport failure, or denied budget request. A reused answer writes a separate
`cache_hit` event. Rejected requests and cache hits have an estimated cost of
zero because no generation request was sent. Failed dispatched requests, missing
token counts, and unpriced models keep their cost as `NULL` (unknown). Public
provider events are attached to the request-derived IP source when a trusted
client address is available. Requests with no trusted address remain in
aggregate provider totals but cannot be included in source groupings. No
prompts, answers, cookies, or raw IP addresses are written to the analytics
table.

Costs use versioned **paid standard** prices effective when the event was
recorded. They are estimates, not invoices: free allowances, caching discounts,
regional or batch rates, provider rounding, and billing changes may differ.
The current `2026-12-09` price version uses these USD rates per million tokens:

| Model | Input | Output | Source |
| --- | ---: | ---: | --- |
| Gemini 3.1 Flash Lite | $0.25 | $1.50 | [Google pricing](https://ai.google.dev/gemini-api/docs/pricing) |
| Gemini Embedding 001 | $0.15 | — | [Google pricing](https://ai.google.dev/gemini-api/docs/pricing) |
| GPT-6 Luna | $0.10 | $0.50 | [Model pricing](https://developers.openai.com/api/docs/models/gpt-6-luna) |
| text-embedding-3-small | $0.02 | — | [Model pricing](https://developers.openai.com/api/docs/models/text-embedding-3-small) |
| text-embedding-3-large | $0.13 | — | [Model pricing](https://developers.openai.com/api/docs/models/text-embedding-3-large) |
| voyage-4-lite | $0.02 | — | [MongoDB model pricing](https://www.mongodb.com/docs/voyageai/models/) |
| Claude Haiku 5.5 | $0.10 | $0.50 | [Anthropic pricing](https://www.anthropic.com/claude-haiku-5-5) |

For Claude Haiku 5.5 prompts over 100,000 input tokens, the estimate uses
$0.50 input and $2.50 output. Add a later price version when rates change;
stored events retain their original estimate and version.

To enable the workflow in a fork, enable GitHub Actions in the fork and add
these repository secrets under Settings → Secrets and variables → Actions:

- `KEEP_ALIVE_URL` is the full HTTPS URL to `/api/maintenance/prune-rate-limits`
  on your deployment. An existing `/api/keep-alive` URL also works. The workflow
  derives the dedicated pruning URL and uses the old path on HTTP 404 or 405
  during rollout.
- `KEEP_ALIVE_SECRET` is the same value configured on your deployment.

The legacy authenticated `POST /api/keep-alive` forwards to the same pruning
handler. Both paths require the same secret and retention validation.

Use `GET /api/health/live` for application responsiveness and
`GET /api/health/ready` for a read-only database readiness check. Configure an
external monitor to send outage and recovery notifications as described in the
[health-check setup](../README.md#health-checks-and-availability-monitoring).

Run **Supabase maintenance** from the Actions tab to check the configuration.
The workflow skips when either secret is missing. It runs on the default
branch on Mondays, Wednesdays, and Saturdays at 03:17 UTC.

GitHub can delay or drop scheduled runs and can disable inactive schedules
in public repositories. Treat this as periodic cleanup and database activity.
Supabase may still pause Free projects when activity is low.
[GitHub scheduling](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule)
· [Supabase project pausing](https://supabase.com/docs/guides/platform/free-project-pausing)
