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

Create a Supabase project. Enable the Data API and automatic row-level
security, and turn off automatic exposure of new tables. Copy the project
URL and a backend secret key from the project’s Connect dialog or API Keys
settings. Use the `sb_secret_` key for `SUPABASE_SERVICE_ROLE_KEY`. Keep it
on the server. [Supabase project setup](https://supabase.com/docs/guides/getting-started) ·
[Supabase API keys](https://supabase.com/docs/guides/api/api-keys)

Use Supabase CLI v3 to link the checkout and apply the checked-in migrations
in order. Replace `YOUR_PROJECT_REF` with the reference for your own project.
Check the project and branch shown by the dry run before applying the migration
list. The migrations provision the private `resumes` bucket for PDFs up to
4 MiB. The admin upload form writes to this bucket.

```sh
npx supabase@3 login
npx supabase@3 link --project-ref YOUR_PROJECT_REF
npx supabase@3 db push --remote --dry-run
npx supabase@3 db push --remote
npx supabase@3 migration list --remote
```

For a disposable local database, run `npx supabase@3 start` with Docker running.
The CLI applies the migrations automatically. Use the local API URL and secret
key for `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`. Keep local keys and
data separate from hosted settings.
[Supabase CLI setup](https://supabase.com/docs/guides/local-development/cli/getting-started)

Create a Gemini API key in Google AI Studio for `GOOGLE_GENERATIVE_AI_API_KEY`.
The app uses `gemini-2.5-flash` for answers and `gemini-embedding-001` for
768-dimensional embeddings. [Gemini API keys](https://ai.google.dev/gemini-api/docs/api-key)

Fill in the applicable values in `.env.local`. Generate a different random
value for each secret and signing or hashing key, for example by running
`openssl rand -hex 32` separately for each. Keep values out of Git and
leave the tracked [.env.example](.env.example) empty.

| Variable | Value |
| --- | --- |
| `SUPABASE_URL` | Project API URL |
| `SUPABASE_SERVICE_ROLE_KEY` | Server-only Supabase secret key |
| `GOOGLE_GENERATIVE_AI_API_KEY` | Server-only Gemini API key |
| `ADMIN_SECRET` | Password for admin sign-in and optional direct ingestion |
| `ADMIN_SESSION_SECRET` | Separate session-signing secret of at least 32 bytes |
| `APP_ORIGIN` | Public origin when running behind a reverse proxy |
| `IP_HASH_SALT` | Separate client IP hashing key of at least 32 bytes |
| `CHAT_TRUSTED_IP_HEADER` | Verified client IP header supplied by the proxy on non-Vercel production hosts |
| `KEEP_ALIVE_SECRET` | Separate bearer secret for maintenance |
| `RATE_LIMIT_RETENTION_DAYS` | Optional whole days from 1 to 365, default 7 |
| `RESUME_MIN_SIMILARITY` | Optional retrieval threshold from 0 to 1, default 0.65 |
| `SEMANTIC_CACHE_ENABLED` | Leave empty until cache calibration is verified |
| `SEMANTIC_CACHE_MIN_SIMILARITY` | Optional cache cosine floor, default 0.95 |
| `SEMANTIC_CACHE_CAPACITY` | Optional maximum cache rows, default 1,000 |
| `PUBLIC_CHAT_ENABLED` | Set to `true` in production after a reviewed resume is published and verified |

Run `npm run dev` and open [localhost:3000](http://localhost:3000).
The portfolio pages can render before you configure providers. The admin and
chat APIs require the corresponding server settings. See the
[Supabase guide](supabase/README.md) for privacy rules and database operations.

## Quality checks

```sh
npm test
npm run lint
npm run typecheck
npm run build
```

Automated tests use synthetic data and stand-ins for external providers.
Live verification requires configured provider credentials.

### Client IP trust for chat rate limiting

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
  values. Chat admission fails closed if the trusted address is unavailable.
  Set `APP_ORIGIN` to the public origin, including the scheme and any non-default
  port. Admin forms, redirects, and cookie security use this origin when the
  server's internal address differs from the public URL. Keep streaming enabled
  at the proxy and turn off response buffering for chat.
- **Local development.** Without a configured trusted header, requests share a
  development-only bucket. The hashing key is still required.
