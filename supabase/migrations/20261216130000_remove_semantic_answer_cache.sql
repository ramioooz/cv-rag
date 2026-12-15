create or replace function public.publish_prepared_resume_with_profile_and_access(
    p_ingestion_id uuid,
    p_profile jsonb,
    p_public_pdf_approved boolean
)
returns jsonb
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
    attempt public.ingestion_attempts%rowtype;
    contents jsonb;
    published_count integer;
    dimensions integer;
    effective_redaction boolean;
begin
    lock table public.resume_chunks in share row exclusive mode;

    if p_public_pdf_approved is null
       or jsonb_typeof(p_profile) is distinct from 'object'
       or octet_length(p_profile::text) > 65536 then
        raise sqlstate 'PT400' using message = 'The profile or original CV access choice is invalid';
    end if;

    select * into attempt from public.ingestion_attempts where id = p_ingestion_id for update;
    select coalesce(pending_redaction_enabled, active_redaction_enabled)
    into effective_redaction from public.ai_pii_settings where singleton;
    if attempt.pii_redaction_enabled is distinct from effective_redaction then
        raise sqlstate 'PT409' using message = 'PII settings changed after résumé preparation. Prepare the résumé again.';
    end if;
    if attempt.pii_redaction_enabled and p_profile ? 'contact'
       and coalesce(p_profile->'contact', '{}'::jsonb) <> '{}'::jsonb then
        raise sqlstate 'PT400' using message = 'Public contact details are unavailable while PII redaction is enabled.';
    end if;

    select c.dimensions into dimensions
    from public.ai_embedding_configurations c
    where c.id = attempt.embedding_configuration_id;
    select jsonb_agg(content order by chunk_index) into contents
    from public.prepared_resume_chunks where ingestion_id = p_ingestion_id;

    if attempt.id is null or attempt.status <> 'prepared'
       or attempt.review_stage is distinct from 'profile_review'
       or attempt.expected_active_ingestion_id is distinct from (select distinct ingestion_id from public.resume_chunks)
       or jsonb_array_length(contents) is distinct from attempt.chunk_count
       or attempt.approved_content_hash is distinct from sha256(convert_to(contents::text, 'UTF8'))
       or exists (
            select from public.prepared_resume_chunks c
            where c.ingestion_id = p_ingestion_id
              and (c.embedding is null
                   or extensions.vector_dims(c.embedding) is distinct from dimensions
                   or extensions.vector_norm(c.embedding) = 0)
       ) then
        raise sqlstate 'PT409' using message = 'Prepared résumé or profile is no longer ready to publish';
    end if;

    published_count := public.publish_reviewed_resume(p_ingestion_id, contents, null);
    perform public.publish_portfolio_profile(p_ingestion_id, p_profile);

    update public.ingestion_attempts
    set public_download_approved = p_public_pdf_approved
    where id = p_ingestion_id;

    update public.ai_embedding_settings
    set active_configuration_id = attempt.embedding_configuration_id,
        pending_configuration_id = case
            when pending_configuration_id = attempt.embedding_configuration_id then null
            else pending_configuration_id
        end,
        updated_at = now()
    where singleton;

    update public.ai_pii_settings
    set active_redaction_enabled = attempt.pii_redaction_enabled,
        pending_redaction_enabled = case
            when pending_redaction_enabled = attempt.pii_redaction_enabled then null
            else pending_redaction_enabled
        end,
        updated_at = now()
    where singleton;

    return jsonb_build_object('status', 'published', 'chunkCount', published_count);
end;
$$;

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
begin
    -- Take the same résumé lock first as publication and wizard operations.
    lock table
        public.resume_chunks,
        public.ingestion_attempts,
        public.prepared_resume_chunks,
        public.portfolio_profiles
    in access exclusive mode;

    update public.ingestion_attempts
    set expected_active_ingestion_id = null
    where expected_active_ingestion_id is not null;

    -- Supabase's safeupdate guard rejects table-wide deletes without a WHERE clause.
    -- These deletes intentionally clear the portfolio tables, so make that scope explicit.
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
        'deletedProfiles', deleted_profiles
    );
end;
$$;

revoke all on function public.reset_portfolio_data() from public, anon, authenticated, service_role;
grant execute on function public.reset_portfolio_data() to service_role;

drop function public.lookup_semantic_answer(uuid, text, uuid[], text, extensions.vector, double precision);
drop function public.touch_semantic_answer(uuid, uuid, text, uuid[], text);
drop function public.store_semantic_answer(uuid, text, uuid[], text, extensions.vector, text, integer);
drop table public.semantic_answer_cache;
