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
