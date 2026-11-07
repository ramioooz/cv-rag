# Portfolio RAG Chatbot

A portfolio site for answering questions using information from a resume. The current scaffold provides a Next.js app with TypeScript and Tailwind CSS, a template for server environment variables, and development checks with ESLint and Vitest.

## Local development

Use Node.js 22.12 or later in the 22.x series and npm.

```bash
npm ci
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). The home page lives in [src/app/page.tsx](src/app/page.tsx).

## Environment variables

The scaffold runs without credentials. As features are configured, use [.env.example](.env.example) as the template for a local `.env.local` file. Git ignores local environment files. Keep values in the committed example empty.

## Quality checks

```bash
npm run lint
npm run typecheck
npm run build
```

Run `npm test` for a single test run or `npm run test:watch` while writing tests. Vitest discovers `*.test.ts` files under `src/` and runs them in Node.js. Mock external services in unit tests.

While the suite is empty, use `npm test -- --passWithNoTests` to verify that the runner starts and loads its configuration.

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
