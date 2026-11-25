-- Supabase safeupdate rejects unfiltered DELETE statements, including inside RPCs.
-- Publishing intentionally clears the full semantic answer cache after the active
-- résumé and profile have both been updated.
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
begin
    lock table public.resume_chunks in share row exclusive mode;

    if p_public_pdf_approved is null
       or jsonb_typeof(p_profile) is distinct from 'object'
       or octet_length(p_profile::text) > 65536 then
        raise sqlstate 'PT400' using message = 'The profile or original CV access choice is invalid';
    end if;

    select * into attempt
    from public.ingestion_attempts
    where id = p_ingestion_id
    for update;

    select c.dimensions into dimensions
    from public.ai_embedding_configurations c
    where c.id = attempt.embedding_configuration_id;

    select jsonb_agg(content order by chunk_index) into contents
    from public.prepared_resume_chunks
    where ingestion_id = p_ingestion_id;

    if attempt.id is null
       or attempt.status <> 'prepared'
       or attempt.review_stage is distinct from 'profile_review'
       or attempt.expected_active_ingestion_id is distinct from (select distinct ingestion_id from public.resume_chunks)
       or jsonb_array_length(contents) is distinct from attempt.chunk_count
       or attempt.approved_content_hash is distinct from sha256(convert_to(contents::text, 'UTF8'))
       or exists (
            select
            from public.prepared_resume_chunks c
            where c.ingestion_id = p_ingestion_id
              and (
                  c.embedding is null
                  or extensions.vector_dims(c.embedding) is distinct from dimensions
                  or extensions.vector_norm(c.embedding) = 0
              )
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

    delete from public.semantic_answer_cache where true;

    return jsonb_build_object('status', 'published', 'chunkCount', published_count);
end;
$$;
