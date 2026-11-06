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
