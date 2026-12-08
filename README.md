# Portfolio RAG Chatbot

A Next.js portfolio with a resume-grounded visitor chat. The admin area lets
you upload a PDF, review the extracted text, publish a searchable resume,
and inspect retrieval diagnostics and ingestion history. The app uses
Supabase for storage and retrieval and Gemini for embeddings and answers.

## Local setup

Use Node.js 22.12 or later in the 22.x series and npm.

```sh
git clone YOUR_REPOSITORY_URL rag-portfolio-starter
cd rag-portfolio-starter
npm ci
cp .env.example .env.local
```

Start Docker and run these commands from the repository root. The first
start downloads any missing images, starts the local Supabase containers,
and applies the checked-in migrations to the local database.

```sh
npx supabase@3 start
npx supabase@3 status
```

Keep the local Supabase stack running while developing. `npm run dev`
automatically applies any migrations added since the stack was last updated,
so the local database stays in sync after pulling changes.

Analytics are recorded from server requests, without browser cookies, a tracking
script, or an allow/decline prompt. The portfolio Proxy records allowlisted page
requests and ignores framework prefetch requests. Chat and embedding usage is
attached to the same server-derived source where a trusted client address is
available. This measures requests, not unique people or verified devices.

Source groups use a keyed IP-derived value that rotates every 30 days. Raw IP
addresses are not stored in analytics. People sharing an address may share a
group, and groups change at rotation boundaries. On Vercel, country uses the
platform's `x-vercel-ip-country` request header. Other production hosts show
`Unknown` unless the hosting metadata is added in code. Local development is
labelled `Localhost` and makes no external geolocation lookup. The footer links
to a privacy information page describing the recorded fields.

In `.env.local`, set `SUPABASE_URL` to the local API URL shown in the CLI output
(normally `http://127.0.0.1:54321`). Set `SUPABASE_SERVICE_ROLE_KEY` to the local
server secret key shown there. The migrations create a private `resumes` bucket
for PDF uploads up to 4 MiB. Use synthetic resumes in this local database.
[Supabase CLI setup](https://supabase.com/docs/guides/local-development/cli/getting-started)

You do not need model API keys to start the app. After sign-in, enter the
response and embedding model keys in Provider Settings. The app saves them in
Supabase Vault. The default models are `gemini-3.1-flash-lite` for answers and
`gemini-embedding-001` for 768-dimensional embeddings.

The example environment file starts with suggested Gemini free-tier budgets:
15 chat requests per minute and 500 per day, plus 100 embedding requests per
minute and 1,000 per day. Google assigns quotas per project and model, and these
limits can change; confirm the active values in [Google AI Studio's rate-limit
page](https://aistudio.google.com/rate-limit). Admin-saved system settings take
precedence over the environment values.

Fill in the applicable values in `.env.local`. Generate a different random
value for each secret and signing or hashing key, for example by running
`openssl rand -hex 32` separately for each. Keep values out of Git; the tracked
[.env.example](.env.example) contains blank placeholders.

| Variable | Value |
| --- | --- |
| `SUPABASE_URL` | Project API URL |
| `SUPABASE_SERVICE_ROLE_KEY` | Server-only Supabase secret key |
| `PROVIDER_CHAT_RPM`, `PROVIDER_CHAT_RPD` | Shared chat requests per minute/day (suggested Gemini free-tier starting values: `15` / `500`) |
| `PROVIDER_EMBEDDING_RPM`, `PROVIDER_EMBEDDING_RPD` | Shared embedding requests per minute/day (suggested Gemini free-tier starting values: `100` / `1000`) |
| `ADMIN_SECRET` | Password for admin sign-in and optional direct ingestion |
| `ADMIN_SESSION_SECRET` | Separate session-signing secret of at least 32 bytes |
| `APP_ORIGIN` | Public origin when running behind a reverse proxy |
| `IP_HASH_SALT` | Server-only HMAC key of at least 32 bytes for rate limiting and analytics source grouping |
| `CHAT_TRUSTED_IP_HEADER` | Verified client IP header supplied by the proxy on non-Vercel production hosts |
| `KEEP_ALIVE_SECRET` | Separate bearer secret for maintenance |
| `RATE_LIMIT_RETENTION_DAYS` | Optional whole days from 1 to 365, default 7 |
| `ANALYTICS_RETENTION_DAYS` | Optional whole days from 1 to 365, default 90 |
| `RESUME_MIN_SIMILARITY` | Optional vector-candidate floor from 0 to 1, default 0; lexical candidates bypass it |
| `SEMANTIC_CACHE_ENABLED` | Leave empty until cache calibration is verified |
| `SEMANTIC_CACHE_MIN_SIMILARITY` | Optional cache cosine floor, default 0.95 |
| `SEMANTIC_CACHE_CAPACITY` | Optional maximum cache rows, default 1,000 |
| `PUBLIC_CHAT_ENABLED` | Set to `true` in production after a reviewed resume is published and verified |

Run `npm run dev` and open [localhost:3000](http://localhost:3000).
The portfolio pages can render before you configure providers. The admin and
chat APIs require the corresponding server settings. See the
[Supabase guide](supabase/README.md) for privacy rules and database operations.

Before deploying, run the quality checks below and verify the full local flow.
Sign in at `/admin`, upload and review a synthetic resume, publish it, and
verify a grounded answer and an unsupported question in **Test chat**. Use
the local database for failure and resume replacement checks. When you're done,
run `npx supabase@3 stop` to stop the containers.

## Quality checks

```sh
npm test
npm run lint
npm run typecheck
npm run build
```

Automated tests use synthetic data and stand-ins for external providers.
Live verification requires configured provider credentials.

### Retrieval and model allowance

Search combines vector similarity and PostgreSQL full-text matching, fuses
their candidate ranks, then selects up to five complete chunks in code.
Bounded recent history helps resolve follow-up references; only reviewed
resume excerpts support the answer. One generation request produces both
the answer and source-checked suggested questions. No rewrite or reranking
generation request is made. A normal turn also makes one query-embedding
request; publishing a resume requires separate document embeddings.

Before rollout, check the project's tier and each configured model's actual
allowance once in the provider console. Use a project without paid billing
for a strict free-only deployment. The application does not query account
or billing APIs, change billing, detect the tier, or guarantee a zero bill
for a billed project. Set the four required request budgets conservatively,
leaving room for other applications using the same provider project.
Requests outside this database are not counted by these application limits.

The additive migration provides atomic per-model minute/day admission and
shared cooldowns across visitors and instances. Missing settings or failed
admission prevent provider dispatch. Daily windows reset at Pacific midnight.
A quota response records a shared cooldown; there are no automatic retries
or alternate models/providers. Budgets limit requests, not provider token
quotas: prompts are separately bounded to 28,000 UTF-8 bytes including
instructions, with at most 16,000 source bytes and 400 output tokens.
Returned token counts are recorded for observation.

For local testing, apply the new migration to the intended disposable
database, configure the budgets, then prepare, review and publish the CV
again to use the improved reading order and job-entry chunks. Existing
published data is not rewritten by the migration. Check follow-ups, a
missing-information question and the public suggestions before rollout.
Keep semantic caching disabled until its new response policy is verified.

### Client IP trust for operation rate limiting

Set a random server-only `IP_HASH_SALT` of at least 32 bytes. The application
derives a keyed rate-limit identifier from the client address and sends only
that identifier to the database. Visitors who share a public IP also share
a rate-limit bucket.

- **Vercel.** With the platform's `VERCEL=1` environment flag, the application
  uses `x-vercel-forwarded-for`. If a proxy sits in front of Vercel, confirm
  which address Vercel reports for your configuration. See
  [Vercel request headers](https://vercel.com/docs/headers/request-headers).
- **Other Node.js or container hosts.** Keep the origin reachable only through
  a trusted reverse proxy. Set `CHAT_TRUSTED_IP_HEADER` to a header such as
  `x-portfolio-client-ip`. Configure the proxy to overwrite that header with
  a single verified client address on every request and discard caller-supplied
  values. Admission fails closed if the trusted address is unavailable.
  Set `APP_ORIGIN` to the public origin, including the scheme and any non-default
  port. Admin forms, redirects, and cookie security use this origin when the
  server's internal address differs from the public URL. Keep streaming enabled
  at the proxy and turn off response buffering for chat.
- **Local development.** Without a configured trusted header, requests share a
  development-only bucket. The hashing key is still required.

### Operation allowances

All request-count allowances use rolling windows per trusted client IP.
Each operation has a separate counter; PDF upload and direct ingestion share
one preparation counter. Clients sharing a public IP share each allowance.
The existing `CHAT_TRUSTED_IP_HEADER` setting applies to all limited routes.

| Operation | Allowance |
| --- | --- |
| Public chat | 10 per minute |
| Admin sign-in | 10 per 5 minutes |
| Admin test chat | 10 per minute |
| Generate profile draft | 3 per 10 minutes |
| Prepare PDF through upload or direct ingestion | 20 per 10 minutes, shared |
| Upload portrait | 30 per 10 minutes |
| Publish resume requiring new embeddings | 3 per 10 minutes |
| Publish profile | 60 per minute |
| Read public portrait | 300 per minute |
| Preview portrait in administration | 300 per minute |
| Download public PDF | 60 per minute |
| Read download consent | 60 per minute |
| Update download consent | 60 per minute |
| Authenticated maintenance, including the legacy entry point | 10 per minute |

Protected operations authenticate before consuming their allowance. Sign-in
checks its allowance before verifying the password. Limits run before costly
work. Requests denied because their allowance is exhausted do not add a
counter row. Only derived identifiers
and timestamps are stored, with the existing retention cleanup unchanged.

Exhausted allowances return `429` and `Retry-After` in seconds. The retry delay
is conservatively the full policy window. Requests return `503` if the trusted
identity, database admission, or admission response cannot be verified.
Health checks and sign-out remain outside the request-count limiter.
Successfully published resume retries return their existing result without
creating embeddings again or consuming another publication allowance.

## Admin workflows

1. Open `/admin` and sign in with `ADMIN_SECRET`.
2. Choose **Resume PDF** and select **Prepare preview**. Use a PDF with
   selectable text, up to 4 MiB and 25 pages.
3. Review every extracted chunk, correct text, and remove remaining private
   details. Select **Approve reviewed text and publish**. Publication replaces
   the active resume only after the reviewed chunks and their embeddings are
   ready. A failed publication leaves the active resume available.
4. Use **Test chat** to inspect answers, retrieved chunks, and similarity
   scores. Adjust the optional threshold or limit to diagnose retrieval.
5. Check **Ingestion history** for the active resume and recent attempts.
   Restoring earlier content requires preparing and publishing its PDF again.
   Sign out when finished.

For an existing object in the private `resumes` bucket, the optional
`POST /api/ingest` accepts the `x-admin-secret` header and a JSON body such as
`{"path":"imports/resume.pdf"}`. It prepares a preview. Use the admin upload
form for the complete review and publication workflow.
[Direct ingestion and privacy rules](supabase/README.md#prepare-a-resume-preview-from-private-storage)

## Deployment

### Hosted Supabase

After local verification, prepare the Supabase project the deployment will use.
Enable the Data API and automatic row-level security, and turn off automatic
exposure of new tables. Copy the hosted project URL and backend `sb_secret_` key
from its Connect dialog or API Keys settings into the deployment environment.
Keep the local database URL and key in `.env.local`.
[Supabase project setup](https://supabase.com/docs/guides/getting-started) ·
[Supabase API keys](https://supabase.com/docs/guides/api/api-keys)

Replace `YOUR_PROJECT_REF` with the hosted project reference. Verify the
project, branch, and pending migration list in the dry run before applying it.

```sh
npx supabase@3 login
npx supabase@3 link --project-ref YOUR_PROJECT_REF
npx supabase@3 db push --remote --dry-run
npx supabase@3 db push --remote
npx supabase@3 migration list --remote
```

### Vercel

1. Put the code in a GitHub repository you own or can import. If you started
   with a local clone, fork the source repository or push the clone to your
   own GitHub repository. Complete [local verification](#local-setup) and the
   [hosted migration steps](#hosted-supabase) before the first deployment.
2. Sign in to Vercel, select your team, and choose **Create New → Project**.
   Under **Import Git Repository**, connect GitHub and select the repository.
   For a private repository, grant the Vercel GitHub app access to that
   repository in GitHub. Return to Vercel and click **Import**.
3. On the project configuration screen, choose a project name, the **Next.js**
   framework preset, and the repository root (`./`). Keep the default build
   and output settings. Use Node.js 22.x and `main` as the production branch.
   If those controls are absent during import, check the Node.js version and
   production branch tracking in Project Settings after the project is created.
4. Expand **Environment Variables** and use the names in the
   [environment variable table](#local-setup). Add `SUPABASE_URL` and the
   credentials `SUPABASE_SERVICE_ROLE_KEY`, `ADMIN_SECRET`,
   `ADMIN_SESSION_SECRET`, and `IP_HASH_SALT`. Model API keys are entered later
   in Provider Settings and stored in Supabase Vault. Add
   `KEEP_ALIVE_SECRET` if you plan to enable maintenance. Use the **Secret**
   type for credentials and scope the hosted values to **Production**. Set
   `PUBLIC_CHAT_ENABLED=false` and `SEMANTIC_CACHE_ENABLED=false` for the
   first deployment. Configure preview values separately if you use previews.
5. Click **Deploy**. After the build succeeds, open the deployment URL and
   check the production branch, Node.js version, and environment settings.
   Keep Vercel's system environment variables exposed so the app receives
   `VERCEL=1` and uses Vercel's client-IP header. If you added or changed
   environment variables in Project Settings, redeploy to use those values.
6. Sign in at `/admin`. In Provider Settings, save your response and embedding
   keys and run both connection tests. The RAG Wizard unlocks after both pass.
   Use the Wizard to publish a reviewed resume and verify retrieval in
   **Test chat**. When you're ready for visitor traffic, set
   `PUBLIC_CHAT_ENABLED=true`, redeploy, and run the
   [release smoke checks](#release-smoke-checks). Enable cache reuse only
   after calibrating it for your deployment.

After GitHub is connected, a push to a feature branch normally triggers a
Preview deployment. The checked-in `vercel.json` disables independent Git
production deployments from `main`. The release workflow below coordinates
production database migrations and application deployment after a merge.
The scheduled maintenance workflow calls its separate cleanup endpoint.

[Vercel Git import](https://vercel.com/docs/git#deploying-a-git-repository) ·
[Vercel project settings](https://vercel.com/docs/project-configuration/project-settings) ·
[Vercel environment variables](https://vercel.com/docs/environment-variables) ·
[Vercel Secret variables](https://vercel.com/changelog/environment-variables-now-use-config-and-secret-types)

### Automated production releases

After the first hosted setup, add these repository secrets under
**Settings → Secrets and variables → Actions**:

| Secret | Value |
| --- | --- |
| `SUPABASE_ACCESS_TOKEN` | Project-scoped token with Project Settings, API Keys, and API Key Secrets Read permissions |
| `SUPABASE_DB_PASSWORD` | Hosted PostgreSQL database password |
| `SUPABASE_PROJECT_ID` | Hosted project reference |
| `VERCEL_TOKEN` | Deployment access token scoped to the intended team; project-only tokens cannot retrieve the CLI's account settings |
| `VERCEL_ORG_ID` | Hosting team ID |
| `VERCEL_PROJECT_ID` | Hosting project ID |

Under the **Variables** tab in the same Actions settings, add
`SUPABASE_DB_POOLER_HOST`. In the hosted database dashboard, open **Connect →
Session pooler** and copy only the hostname, such as
`aws-0-us-east-1.pooler.supabase.com`. Copy the actual host shown for your
project; do not derive it from the region or include a scheme, port, password,
or path.

Release migrations use this IPv4-compatible shared session pooler on port
`5432`. The workflow builds the connection URL from the hostname and existing
project-reference and database-password secrets, encodes reserved password
characters, requires TLS, and masks the assembled URL before using it. The
application's runtime connection settings remain separate.

Runtime settings such as the model key and admin password are configured in
the hosting project's Production environment. The release workflow pulls the
production project settings before building its deployment artifact.

The workflows separate validation from publication:

1. **Continuous integration** (`.github/workflows/ci.yml`) runs for pull
   requests to `main`. One job runs dependency installation, lint, type
   checking, tests, and a production build. A second starts disposable local
   database services in Docker and resets the database to execute every
   repository migration, without seed data or hosted credentials. Cleanup
   removes the containers and data volumes even when validation fails.
2. **Continuous deployment** (`.github/workflows/cd.yml`) runs after changes
   reach `main`. It calls the same integration workflow and waits for both
   jobs to pass before publishing. Production publication is not a PR job,
   so it does not appear as a skipped check on the PR.
3. The release checks credential presence and confirms its revision is the
   latest `main` commit. It pulls production settings and builds the deployment
   artifact before changing the database.
4. It links the intended hosted database, connects through the configured
   session pooler, previews pending migrations, and applies them in order.
   Existing migration history prevents reapplying
   successful migrations. This step deploys migrations and skips vault changes.
5. It deploys the prebuilt application and verifies fresh liveness and
   readiness responses through authenticated requests to the exact deployment,
   including deployments protected by hosting access controls. The run summary
   links to the deployment.

Only one production release runs at a time. An active release completes before
another starts. Rapid merges can replace an older pending run with the newest
pending run. A queued run for an obsolete revision stops before publishing.
Keep database changes compatible with the application currently serving
visitors, because the migration can succeed before an application deployment
fails. Removing a column or changing its meaning may require staged releases.

Migration validation proves that the migration chain executes against a
fresh local database. It does not detect a migration that was never written,
prove compatibility with existing production data, or replace review of
potentially destructive schema changes. The production dry run still lists
pending migrations immediately before they are applied.

Open **Actions → Continuous integration** for PR checks and
**Actions → Continuous deployment** for release stages. To retry, select
**Run workflow** on `main` so the latest revision is built and released. Manual
runs on other branches skip production publication. Resolve failed credentials,
checks, or migrations before retrying. If deployment or health verification
fails after migration, inspect the deployment and fix forward or restore a
compatible application version. Applied database migrations require a separate,
reviewed corrective migration when needed.

Quality-check failures stop the release before database changes. Database
failures stop deployment. Health verification reports failure after publication
so the operator can investigate the live deployment. The workflow uses pinned
CLI versions and action revisions. Token renewal requires updating the matching
repository secret before the next release.

[Database deployment automation](https://supabase.com/docs/guides/deployment/managing-environments)
· [Deployment build workflow](https://vercel.com/kb/guide/how-can-i-use-github-actions-with-vercel)
· [Git deployment controls](https://vercel.com/docs/project-configuration/git-configuration)

### Docker and other Node hosts

Build the image and pass the server configuration at runtime. This example
puts the container on a Docker network that a trusted reverse proxy can join.

```sh
docker network create portfolio
docker build -t portfolio-rag .
docker run -d --name portfolio-rag --network portfolio \
  --env-file .env.local portfolio-rag
```

Point the proxy to `http://portfolio-rag:3000` on the private network.
Configure TLS, set `APP_ORIGIN` to the public origin, overwrite the trusted
client-IP header, and allow streaming responses as described above. A plain
Node deployment uses `npm ci`, `npm run build`, and `npm start` with the same
runtime variables and proxy settings.
[Next.js self-hosting](https://nextjs.org/docs/app/guides/self-hosting)

### Health checks and availability monitoring

- `GET /api/health/live` returns HTTP 200 with `{"status":"ok"}` when the
  application can respond. It operates independently of database availability.
- `GET /api/health/ready` performs a small read-only database check with a
  three-second timeout. It returns HTTP 200 with `{"status":"ready"}` or
  HTTP 503 with `{"status":"unavailable"}`. Responses expose a generic status
  and use `Cache-Control: no-store`.

To configure an external uptime monitor after deployment:

1. Add an HTTPS GET monitor for your deployment’s `/api/health/ready` endpoint.
2. Require HTTP 200 and the readiness status `ready`. Configure a ten-second
   request timeout to allow for network latency and function startup.
3. Start with a five-minute check interval and notify after two consecutive
   failures. Enable recovery notifications when a subsequent check succeeds.
4. Add a second monitor for `/api/health/live` if you want separate visibility
   into application responsiveness and database availability.
5. Verify the notification destination using the monitor’s test-notification
   feature. Rehearse failure and recovery against a test deployment.

Both health endpoints are read-only and bypass model providers. Monitor requests
consume application requests and, for readiness, small database reads.
Each monitored hostname must be accessible to the monitoring service. Configure
any deployment-protection access needed for a protected preview before testing.

[Liveness and readiness conventions](https://kubernetes.io/docs/concepts/workloads/pods/probes/)

### Scheduled maintenance

Enable GitHub Actions in your fork and set the repository secrets
`KEEP_ALIVE_URL` and `KEEP_ALIVE_SECRET`. Set the URL to your deployment’s full
HTTPS `/api/maintenance/prune-rate-limits` endpoint and use its configured
maintenance secret. The workflow also accepts an existing `/api/keep-alive`
URL and derives the new pruning URL. The old authenticated POST route forwards
to the same handler for compatibility. During rollout, the workflow retries the
old path only if the new endpoint returns HTTP 404 or 405.

Run **Supabase maintenance** manually to check the setup. Confirm the step log
says `Maintenance completed.` The health checks and scheduled pruning have
separate endpoints and schedules.
[Schedule and retention settings](supabase/README.md#scheduled-maintenance)

## Release smoke checks

Run the upload, replacement, and failure checks below locally with synthetic
resumes first. On the live deployment, check the public pages, admin access,
and retrieval against the approved resume.

- Open the portfolio pages. Check that `/admin` redirects before sign-in.
- Sign in, upload a PDF, verify the preview removes recognizable private
  details, publish, and check history and **Test chat**. Sign out and confirm
  protected requests require a session again.
- Ask a supported question and an unsupported question in visitor chat.
  Check that the grounded answer and fallback render over the stream.
- Submit a question over 500 characters and verify rejection. From one
  verified client IP, send 10 valid requests within a minute and expect
  HTTP 429 on request 11.
- Cause a failed preparation or publication and confirm the previous active
  resume remains searchable. Verify maintenance with a manual workflow run.

## Limitations

Text extraction requires a text layer. Automatic redaction and instruction
detection cover recognizable patterns and can miss unfamiliar forms. Review
the source and preview before publication. Visitor answers are held until the
complete text passes the safety check, then sent over the chat stream.

Source citations, conversational query rewriting, voice, visitor logging,
resume rollback, and a usage dashboard are deferred.
