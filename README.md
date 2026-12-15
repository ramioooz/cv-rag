# CV-RAG

[![CI](https://github.com/ramioooz/cv-rag/actions/workflows/ci.yml/badge.svg)](https://github.com/ramioooz/cv-rag/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
[![Node.js](https://img.shields.io/badge/node-%3E%3D22.12-339933)](https://nodejs.org/)
[![Next.js](https://img.shields.io/badge/Next.js-16-black)](https://nextjs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5-3178c6)](https://www.typescriptlang.org/)

A personal portfolio with a résumé-grounded chat assistant: a public, responsive
site with section navigation, résumé access, and visitor chat, plus an admin
workspace for publishing reviewed résumé content. Built on Next.js and
Supabase; Gemini is the default provider for chat and embeddings, with keys
configured in the admin area and stored in Supabase Vault.

![Three-screen layered preview with the portfolio homepage in front, chat on the left, and analytics on the right](docs/images/readme-layered-stack-banner.png)

> **Live demo:** [rambo.ae](https://rambo.ae/)

## Table of contents

- [What is this](#what-is-this)
- [How it works](#how-it-works)
- [Screenshots](#screenshots)
- [Prerequisites](#prerequisites)
- [Quickstart: local setup](#quickstart-local-setup)
- [Configure providers](#configure-providers)
- [Publish a résumé](#publish-a-résumé)
- [Quality checks](#quality-checks)
- [Deployment](#deployment)
  - [Hosted Supabase](#hosted-supabase)
  - [Vercel](#vercel)
  - [Docker and other Node hosts](#docker-and-other-node-hosts)
- [Operations](#operations)
- [Release smoke checks](#release-smoke-checks)
- [Troubleshooting](#troubleshooting)
- [Environment variable reference](#environment-variable-reference)
- [Analytics and privacy](#analytics-and-privacy)
- [Admin workflows](#admin-workflows)
- [Limitations](#limitations)
- [Contributing](#contributing)
- [License](#license)

## What is this

CV-RAG is a starter template you can clone, configure, and deploy as your own
public portfolio:

- **Public portfolio** — a responsive page with profile sections, résumé
  download, and a visitor chat assistant.
- **Admin workspace** — a guided résumé workflow (prepare → review → test →
  publish), plus controls for public profile visibility, providers, typography,
  budgets, privacy, analytics, and system maintenance.
- **Backend** — Next.js App Router, Supabase (Postgres + Storage + Vault) for
  persistence, and AI providers (Gemini by default) for chat and embeddings.

This is a **starter template**. Replace the sample content and use your own
credentials, database, domain, and provider accounts before launch.

## How it works

The app is a Next.js portfolio with an admin workspace and a backend built on
Supabase. Two diagrams show the two levels of the résumé-grounded chat:

### Query path

The visitor-facing request lifecycle — from a question to a streamed, grounded
answer (or a safe fallback).

![Query path: validation, retrieval, evidence check, and answer or fallback](docs/images/rag-query-path.svg)

### Retrieval pipeline

How a question becomes grounded context — the publish side (PDF → extract →
chunk → review → embed → store) and the query side (question → embed → hybrid
search → cosine floor → rerank → top-5).

![Publishing and retrieval flows from résumé upload to selecting reviewed evidence](docs/images/rag-retrieval-pipeline.svg)

- **Portfolio pages** render published profile sections and are proxied for
  lightweight server-side request analytics.
- **Admin workspace** (`/admin`) drives the résumé pipeline and settings. It
  requires an `ADMIN_SECRET` session and never exposes provider keys to the
  browser.
- **API routes** under `/api` handle chat (streaming, grounded in reviewed
  résumé chunks), résumé ingestion and publication, downloads, health checks,
  and maintenance.
- **Supabase** stores profiles, résumé chunks and embeddings, provider
  configuration, analytics, rate limits, and secrets (in Vault).

Rate limits protect public chat and selected admin operations. Shared provider
budgets limit chat and embedding requests across deployments using the same
database. See [Analytics and privacy](#analytics-and-privacy).

## Screenshots

The images below use fictional profile details and sample analytics figures.
The portfolio and chat previews are illustrative.

### Public portfolio

![Illustrative portfolio homepage for Alex Morgan with chat alongside the profile](docs/images/portfolio-home-demo.png)

### Portfolio chat

![Illustrative portfolio chat with a sample question and answer](docs/images/portfolio-chat.png)

### RAG Wizard

Review the generated profile and select **Show on website** for each extracted
contact detail you want to publish.

### Analytics

![Analytics overview with sample figures](docs/images/admin-analytics-overview.jpg)

![Analytics traffic and provider details with sample figures](docs/images/admin-analytics-details.jpg)

### Public profile controls

Use Public profile settings to control the profile photo, original CV access,
and the footer link. The contact settings link opens the RAG Wizard.

### Provider settings

![Provider and embedding model settings](docs/images/admin-provider-settings.jpg)

### System settings

System Settings includes typography, chat contact redaction, and provider budgets.

![Provider budgets and danger zone controls](docs/images/admin-system-settings-danger-zone.jpg)

## Prerequisites

| For | You need |
| --- | --- |
| Local development | [Node.js](https://nodejs.org/) 22.12 or later in the 22.x series, npm, Git, and a running [Docker-compatible container runtime](https://supabase.com/docs/guides/local-development) such as Docker Desktop. The Supabase CLI runs through `npx`; no global install is needed. |
| Working chat and résumé publishing | An API key for one chat provider and one embedding provider. Google Gemini is the default for both. |
| Production deployment | A hosted [Supabase](https://supabase.com/) project and a hosting account. The Vercel guide below uses a [Vercel](https://vercel.com/) account and a GitHub repository you can import. A Vercel application or project ID is not needed for the Git import path. |

## Quickstart: local setup

**1. Get the code and install dependencies.**

```sh
git clone https://github.com/ramioooz/cv-rag.git
cd cv-rag
npm ci
```

**2. Start Docker and run the app.**

Start Docker Desktop or another Docker-compatible runtime, then run the setup
script from the repository root:

```sh
npm run dev
```

Before Next.js starts, this command:

- checks Docker, and starts local Supabase;
- creates `.env.local` with the local Supabase connection and any missing or
  placeholder admin secrets;
- applies database migrations.

It preserves a valid existing admin password and other settings. After
migrations finish, the terminal shows a sign-in block with the admin URL and
password. The password is also saved in `.env.local` as `ADMIN_SECRET`. Then
open [localhost:3000](http://localhost:3000).

To prepare or repair local settings without starting Next.js, run:

```sh
npm run setup:local
```

`.env.local` is ignored by Git. The portfolio can render before provider keys
are configured.

**3. Configure model providers** — see [Configure providers](#configure-providers).

**4. Publish a test résumé** — see [Publish a résumé](#publish-a-résumé).

### Environment variable quick reference

The local setup command creates `.env.local`, fills in the local Supabase
connection, and generates missing admin/request secrets. Set other values when
using their features. The tracked [.env.example](.env.example) contains only
local defaults and blank optional settings; never add hosted credentials.

See the full [Environment variable reference](#environment-variable-reference).

## Configure providers

Sign in at `/admin` with `ADMIN_SECRET`, open **Provider Settings**, enter a
key for the selected chat and embedding providers, and run both connection
tests. Keys are saved in Supabase Vault, not `.env.local`.

- Google Gemini is the default for both chat and embeddings.
- OpenAI and Voyage can be selected independently for embeddings.
- `voyage-4-lite` supports 512 and 1024 dimensions and needs a separate unscoped
  [Atlas Model API key](https://www.mongodb.com/docs/voyageai/quickstart/).
- Voyage defaults to 512 dimensions, which uses roughly half the vector
  storage of 1024; the larger size remains selectable. Token-based API pricing
  is the same for both, and lower dimensions may slightly reduce retrieval
  quality.

After changing the embedding model, rebuild and publish the résumé so its stored
vectors match the selected model.

> The example request budgets are 15 chat requests/minute and 500/day, plus 100
> embedding requests/minute and 1,000/day. Confirm your project's actual
> quotas in [Google AI Studio](https://aistudio.google.com/rate-limit);
> admin-saved budgets override these environment values.

## Publish a résumé

1. Open `/admin` and sign in with `ADMIN_SECRET`.
2. In the RAG Wizard, upload a PDF with selectable text, up to 4 MiB and
   25 pages, then select **Prepare chunks**.
3. Review and correct the extracted text. Keep the contact details you want
   available in the profile draft. For a first upload, select **Approve chunks
   & continue** and wait for embeddings to be prepared.
4. Use **Test chat** to inspect answers, retrieved chunks, and similarity
   scores. Adjust the optional threshold or limit to diagnose retrieval. For a
   first upload, select **Approve test & continue** to review the profile.
5. Generate or enter the profile. For every email, phone number, or city/region
   in the draft, select **Show on website** to include it in the public Contact
   section. New fields start hidden. Publish the résumé and profile. A replacement
   leaves the existing published content live until the new content is ready.
6. Check **Ingestion history** for the active résumé and recent attempts.
   Restoring earlier content requires preparing and publishing its PDF again.
   Sign out when finished.

### Contact details in visitor chat

**Redact contact details in chat** is enabled by default in **System Settings**.
With it enabled, chat withholds contact details and links to `/contact` only if a
contact field is visible on the public profile. If every field is hidden, the
portfolio omits Contact and the chat reply has no link. With the setting
disabled, chat can return the contact fields published on the website. Settings
changes apply to new replies immediately.

The original CV download has its own visibility setting. If you publish the
original file, readers can see any contact details it contains. Previously
redacted chunks may need to be prepared again from the original PDF to recover
values for a new profile draft.

When finished with the local test workflow, stop Supabase with
`npx supabase@3 stop`.

For an existing object in the private `resumes` bucket, the optional
`POST /api/ingest` accepts the `x-admin-secret` header and a JSON body such as
`{"path":"imports/resume.pdf"}`. It prepares a preview. Use the admin upload
form for the complete review and publication workflow.

## Quality checks

Run these before every deployment:

```sh
npm test
npm run lint
npm run typecheck
npm run build
```

Automated tests use synthetic data and stand-ins for external providers.
Live verification requires configured provider credentials.

### Retrieval and request limits

Search combines semantic and full-text results and supplies up to five
reviewed résumé excerpts to each answer. Unsupported questions should receive
a fallback rather than invented résumé facts. Publishing a résumé makes
separate embedding requests.

Shared provider budgets limit chat and embedding requests across deployments
using the same database. Check your actual model quotas in Google AI Studio
and set the four budget variables conservatively. The app does not check
billing or switch providers automatically.

Per-client request limits protect public chat and admin operations; requests
over the limit return HTTP 429. On Vercel the app uses Vercel's client-IP
header. On another host, configure a trusted proxy and
`CHAT_TRUSTED_IP_HEADER` before enabling public chat.

## Deployment

### Hosted Supabase

After local verification, prepare the Supabase project the deployment will use.
Enable the Data API and automatic row-level security, and turn off automatic
exposure of new tables. Copy the hosted project URL and backend `sb_secret_`
key from its Connect dialog or API Keys settings into the deployment
environment. Keep the local database URL and key in `.env.local`.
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

For this path, use your own GitHub copy, a Supabase project, and a Vercel
account. You do not need a Vercel project ID: Vercel creates the project when
you import the repository. Apply the [personal-copy settings](#personal-copy-settings)
before the first deployment.

1. **Prepare the database.** Complete [local setup](#quickstart-local-setup),
   then apply the [hosted Supabase migrations](#hosted-supabase).
2. **Import your repository.** In Vercel, select **Create New → Project →
   Import Git Repository**. Connect GitHub, grant access if the repository is
   private, then import your fork or copy.
3. **Choose build settings.** Use the **Next.js** preset, root `./`, Node.js
   22.x, and `main` as the production branch. Keep default build/output
   settings. Check any controls absent at import under Project Settings.
4. **Add Production environment variables** from the table below. Use Vercel's
   **Secret** type for credentials. Add Preview values separately if you use
   Preview deployments.
5. **Deploy and configure models.** Click **Deploy**, open `/admin`, enter the
   Gemini key in both Provider Settings forms, and run both connection tests.
   Publish a reviewed résumé in the RAG Wizard and verify **Test chat**.
6. **Open visitor chat.** Set `PUBLIC_CHAT_ENABLED=true`, redeploy, and run the
   [release smoke checks](#release-smoke-checks).

| Environment variable | First deployment |
| --- | --- |
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | Hosted project's API URL and backend secret key; do not use local values. |
| `ADMIN_SECRET`, `ADMIN_SESSION_SECRET`, `IP_HASH_SALT` | Set unique production secrets; do not reuse values generated for local development. |
| `PROVIDER_CHAT_RPM`, `PROVIDER_CHAT_RPD`, `PROVIDER_EMBEDDING_RPM`, `PROVIDER_EMBEDDING_RPD` | Start with the [.env.example](.env.example) values, then match your provider's actual quotas. |
| `PUBLIC_CHAT_ENABLED` | Set to `false` initially. |
| `KEEP_ALIVE_SECRET` | Add only if you enable scheduled maintenance. |

Keep Vercel's system environment variables exposed so the app receives
`VERCEL=1` for its client-IP handling. Redeploy after changing environment
variables in Project Settings. Gemini keys go into Provider Settings and
Supabase Vault, not Vercel environment variables.

After GitHub is connected, pushes to other branches normally trigger Preview
deployments. This source repository deliberately disables independent
production deployments from `main`; its release workflow applies database
migrations before deploying application code.

#### Personal-copy settings

The checked-in `vercel.json` and `.github/workflows/cd.yml` are configured for
the source repository maintainer's release process. Forks do not inherit the
maintainer's credentials. For the manual migration and Vercel Git deployment
path above:

1. In your copy of `vercel.json`, remove the `git` section or change it to
   `"deploymentEnabled": { "main": true }`. Vercel otherwise skips Git
   deployments from `main` for this project.
2. Remove `.github/workflows/cd.yml` or disable it in GitHub Actions. It needs
   production secrets and would otherwise run alongside the manual release.
   Keep `ci.yml` for pull request checks.
3. Follow the manual migration steps below before deploying code that needs
   them. Future schema changes require the same migration-before-deploy order.

These changes apply only to your copy. See [Vercel Git deployment settings](https://vercel.com/docs/project-configuration/git-configuration)
for the behavior of `git.deploymentEnabled`.

[Vercel Git import](https://vercel.com/docs/git#deploying-a-git-repository) ·
[Vercel project settings](https://vercel.com/docs/project-configuration/project-settings) ·
[Vercel environment variables](https://vercel.com/docs/environment-variables) ·
[Vercel Secret variables](https://vercel.com/changelog/environment-variables-now-use-config-and-secret-types)

#### Advanced: GitHub Actions CD

To automate releases, keep `.github/workflows/cd.yml` and keep Vercel's
automatic production deployment from `main` disabled in `vercel.json`. The
workflow runs CI, builds the production artifact, dry-runs and applies pending
Supabase migrations, deploys that artifact to Vercel, then checks production
health. It runs on pushes to `main`; manual runs must target `main`.

In your GitHub repository, add these under **Settings → Secrets and variables →
Actions**. Store credentials as **Secrets** and the pooler hostname as a
**Variable**:

| Name | Where to get it |
| --- | --- |
| Secret `SUPABASE_ACCESS_TOKEN` | Create a Supabase personal access token. |
| Secret `SUPABASE_DB_PASSWORD` | Database password for your hosted Supabase project. |
| Secret `SUPABASE_PROJECT_ID` | Project reference from the Supabase dashboard. |
| Variable `SUPABASE_DB_POOLER_HOST` | Shared pooler hostname from the project's database connection settings; hostname only, such as `aws-0-region.pooler.supabase.com`. |
| Secret `VERCEL_TOKEN` | Create a Vercel access token. |
| Secret `VERCEL_ORG_ID` | Vercel team or account ID. |
| Secret `VERCEL_PROJECT_ID` | Vercel project ID for the imported app. |

Use the same Supabase project and Vercel project that your deployment serves.
Set production environment variables in Vercel before the first workflow run.
Protect the default branch and restrict who can change the workflow or its
secrets. Never commit these credentials. The workflow validates the project
reference and pooler hostname, checks that it is releasing the latest `main`,
and runs health checks after deployment. Keep `ci.yml` for pull request checks.

### Docker and other Node hosts

Build the image and pass the server configuration at runtime. This example
puts the container on a Docker network that a trusted reverse proxy can join.

```sh
docker network create portfolio
docker build -t cv-rag .
docker run -d --name cv-rag --network portfolio \
  --env-file .env.local cv-rag
```

Point the proxy to `http://cv-rag:3000` on the private network.
Configure TLS, set `APP_ORIGIN` to the public origin, overwrite the trusted
client-IP header, and allow streaming responses as described above. A plain
Node deployment uses `npm ci`, `npm run build`, and `npm start` with the same
runtime variables and proxy settings.
[Next.js self-hosting](https://nextjs.org/docs/app/guides/self-hosting)

### Source repository workflows

`ci.yml` checks pull requests. `cd.yml` is the optional production pipeline
described above. `maintenance.yml` is separate and needs your own
`KEEP_ALIVE_URL` and `KEEP_ALIVE_SECRET` repository secrets if you enable
scheduled cleanup.

## Operations

**Health checks.** `GET /api/health/live` checks whether the app responds.
`GET /api/health/ready` checks the database and returns HTTP 503 when
unavailable. Point an uptime monitor at the readiness endpoint if you want
alerts.

**Scheduled cleanup.** To enable scheduled cleanup, set `KEEP_ALIVE_SECRET` in
the deployment and add `KEEP_ALIVE_URL` (the HTTPS
`/api/maintenance/prune-rate-limits` URL) plus the same secret to your
repository actions. Run the **Supabase maintenance** workflow once to confirm
it works.
[Maintenance details](supabase/README.md#scheduled-maintenance)

## Release smoke checks

Run the upload, replacement, and failure checks below locally with synthetic
resumes first. On the live deployment, check the public pages, admin access,
and retrieval against the approved resume.

- Open the portfolio pages. Check that `/admin` redirects before sign-in.
- Sign in, upload a PDF, verify contact details are available in the profile
  draft, publish, and check history and **Test chat**. Sign out and confirm
  protected requests require a session again.
- Publish one contact field and keep another hidden. Ask about each with chat
  redaction enabled and disabled. Hide all fields and check that the Contact
  section and chat link disappear.
- Ask a supported question and an unsupported question in visitor chat.
  Check that the grounded answer and fallback render over the stream.
- Submit a question over 500 characters and verify rejection. From one
  verified client IP, send 10 valid requests within a minute and expect
  HTTP 429 on request 11.
- Cause a failed preparation or publication and confirm the previous active
  resume remains searchable. Verify maintenance with a manual workflow run.

## Troubleshooting

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| `npm run dev` says Docker is missing/stopped | Local Supabase cannot start | Start Docker Desktop (or your Docker-compatible runtime) and re-run `npm run dev`. |
| Chat answers come back empty or ungrounded | Provider not configured | Sign in at `/admin`, complete Provider Settings, run both connection tests. |
| Chat answers fall back to "not sure" | Retrieval floor too strict, or no reviewed résumé | Verify a résumé is published, then relax `RESUME_MIN_SIMILARITY` (default 0) or check chunk review. |
| `HTTP 429` on chat | Budget/rate limit hit | Check Google AI Studio quotas and the four `PROVIDER_*_RPM/RPD` values in Admin/System settings; they override `.env.local`. |
| Changes to environment variables do not take effect | Vercel does not redeploy on env-only changes | Redeploy from Project Settings after editing environment variables. |
| `.env.local` is missing values | Setup script skipped a step | Run `npm run setup:local` to prepare or repair local settings. |

See [Supabase guide](supabase/README.md) for privacy rules and database
operations.

## Environment variable reference

| Variable | Value |
| --- | --- |
| `SUPABASE_URL` | Local project API URL (`http://127.0.0.1:54321`); set the hosted URL only for production |
| `SUPABASE_SERVICE_ROLE_KEY` | Server-only key generated by local Supabase setup; use the hosted project's key only in deployment settings |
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
| `PUBLIC_CHAT_ENABLED` | Set to `true` in production after a reviewed resume is published and verified |

## Analytics and privacy

Analytics count server requests without a browser tracking script or cookie.
The portfolio Proxy records allowlisted pages and ignores framework prefetches.
Chat and embedding usage is grouped with page requests when a trusted client
address is available. These are request counts, not unique people.

Source groups use a keyed IP-derived value that rotates every 30 days. Raw IPs
are not stored. Shared addresses can share a group. Vercel supplies country via
`x-vercel-ip-country`; other hosts show `Unknown` unless hosting metadata is
added. Local development shows `Localhost`. The site footer links to the full
privacy explanation.

## Admin workflows

The admin workspace (`/admin`) is the control center for publishing and
operating the résumé-grounded assistant:

- **Résumé (RAG Wizard)** — prepare, review, test, and publish. See
  [Publish a résumé](#publish-a-résumé).
- **Test chat** — inspect answers, retrieved chunks, and similarity scores.
- **Ingestion history** — review the active resume and recent attempts.
- **Public profile, providers, system settings, analytics** — site-wide
  controls for visibility, models, budgets, typography, and privacy.

For an existing object in the private `resumes` bucket, the optional
`POST /api/ingest` accepts the `x-admin-secret` header and a JSON body such as
`{"path":"imports/resume.pdf"}`. It prepares a preview. Use the admin upload
form for the complete review and publication workflow.
[Direct ingestion and privacy rules](supabase/README.md#prepare-a-resume-preview-from-private-storage)

## Limitations

Résumé extraction requires a PDF with selectable text. Chat redaction and
instruction detection may miss unfamiliar content. Review your source PDF and
extracted text before publication. Approved résumé chunks are sent to the
configured embedding provider.

## Contributing

Bug reports, documentation improvements, and code contributions are welcome.
See the [contribution guide](CONTRIBUTING.md) for local checks and pull request review.

## License

Licensed under the [MIT License](LICENSE). If it helps your project, star the
repository and share improvements.
