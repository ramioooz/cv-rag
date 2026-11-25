create or replace function public.reset_portfolio_data()
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
    deleted_attempts integer;
    deleted_chunks integer;
    deleted_prepared_chunks integer;
    deleted_profiles integer;
    deleted_cached_answers integer;
begin
    -- Take the same résumé lock first as publication and wizard operations.
    lock table
        public.resume_chunks,
        public.ingestion_attempts,
        public.prepared_resume_chunks,
        public.portfolio_profiles,
        public.semantic_answer_cache
    in access exclusive mode;

    update public.ingestion_attempts
    set expected_active_ingestion_id = null
    where expected_active_ingestion_id is not null;

    -- Supabase's safeupdate guard rejects table-wide deletes without a WHERE clause.
    -- These deletes intentionally clear the portfolio tables, so make that scope explicit.
    delete from public.semantic_answer_cache where true;
    get diagnostics deleted_cached_answers = row_count;

    delete from public.portfolio_profiles where true;
    get diagnostics deleted_profiles = row_count;

    delete from public.prepared_resume_chunks where true;
    get diagnostics deleted_prepared_chunks = row_count;

    delete from public.resume_chunks where true;
    get diagnostics deleted_chunks = row_count;

    delete from public.ingestion_attempts where true;
    get diagnostics deleted_attempts = row_count;

    return jsonb_build_object(
        'deletedIngestionAttempts', deleted_attempts,
        'deletedResumeChunks', deleted_chunks,
        'deletedPreparedChunks', deleted_prepared_chunks,
        'deletedProfiles', deleted_profiles,
        'deletedCachedAnswers', deleted_cached_answers
    );
end;
$$;

revoke all on function public.reset_portfolio_data() from public, anon, authenticated, service_role;
grant execute on function public.reset_portfolio_data() to service_role;
