# Supabase database setup

Use a Supabase Cloud development project to apply and verify the database
migrations in this repository. In the Supabase dashboard, enable the Data API
and automatic row-level security (RLS), and turn off automatic exposure of new
tables.

Run the following commands from the repository root. This repository includes
`supabase/config.toml`, so the CLI is already initialized. Run
`npx supabase init` only when setting up a repository without that file.

1. Sign in and link your development project. Replace `YOUR_PROJECT_REF` with
   the reference from your project's dashboard URL.

   ```sh
   npx supabase login
   npx supabase link --project-ref YOUR_PROJECT_REF
   ```

2. Preview the pending migrations and check that the list matches the files
   you expect to apply. The dry run lists pending files without executing
   their SQL.

   ```sh
   npx supabase db push --linked --dry-run
   ```

3. Apply the migrations and verify the recorded versions. Each applied
   migration timestamp should appear in both the Local and Remote columns.

   ```sh
   npx supabase db push --linked
   npx supabase migration list --linked
   ```

   Open the Table Editor in the linked project to check the tables and their
   RLS settings.

Keep database changes in timestamped SQL files under `supabase/migrations/`.
To create a migration, run `npx supabase migration new descriptive_name`.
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
