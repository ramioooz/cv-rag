create function public.reset_portfolio_data()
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
begin
    lock table public.resume_chunks, public.ingestion_attempts in access exclusive mode;

    select count(*) into deleted_attempts from public.ingestion_attempts;
    select count(*) into deleted_chunks from public.resume_chunks;
    select count(*) into deleted_prepared_chunks from public.prepared_resume_chunks;
    select count(*) into deleted_profiles from public.portfolio_profiles;

    update public.ingestion_attempts set expected_active_ingestion_id = null
    where expected_active_ingestion_id is not null;
    delete from public.resume_chunks;
    delete from public.ingestion_attempts;

    return jsonb_build_object(
        'deletedIngestionAttempts', deleted_attempts,
        'deletedResumeChunks', deleted_chunks,
        'deletedPreparedChunks', deleted_prepared_chunks,
        'deletedProfiles', deleted_profiles
    );
end;
$$;

revoke all on function public.reset_portfolio_data() from public, anon, authenticated, service_role;
grant execute on function public.reset_portfolio_data() to service_role;
