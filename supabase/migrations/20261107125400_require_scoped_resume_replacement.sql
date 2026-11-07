create or replace function public.replace_chunks(
    p_ingestion_id uuid,
    p_expected_active_ingestion_id uuid
)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
    active_ingestion_id uuid;
    expected_chunk_count integer;
    published_chunk_count integer;
begin
    -- Serialize publishers before checking the active version.
    lock table public.resume_chunks in share row exclusive mode;

    active_ingestion_id := (
        select distinct c.ingestion_id
        from public.resume_chunks as c
    );

    if active_ingestion_id is distinct from p_expected_active_ingestion_id then
        raise sqlstate 'PT409' using
            message = 'The active resume changed. Refresh the preview before publishing.';
    end if;

    select a.chunk_count into expected_chunk_count
    from public.ingestion_attempts as a
    where a.id = p_ingestion_id
      and a.status = 'prepared'
    for update;

    if not found or expected_chunk_count < 1 then
        raise sqlstate 'PT409' using
            message = 'The ingestion attempt has no prepared resume to publish.';
    end if;

    delete from public.resume_chunks where ingestion_id = active_ingestion_id;

    with moved_chunks as (
        delete from public.prepared_resume_chunks as c
        where c.ingestion_id = p_ingestion_id
        returning c.ingestion_id, c.chunk_index, c.content, c.metadata, c.embedding
    )
    insert into public.resume_chunks (
        ingestion_id, chunk_index, content, metadata, embedding
    )
    select m.ingestion_id, m.chunk_index, m.content, m.metadata, m.embedding
    from moved_chunks as m;

    get diagnostics published_chunk_count = row_count;

    if published_chunk_count <> expected_chunk_count then
        raise sqlstate 'PT409' using
            message = 'Prepared chunks do not match the expected count.';
    end if;

    update public.ingestion_attempts
    set status = 'published',
        published_at = statement_timestamp()
    where id = p_ingestion_id;

    return published_chunk_count;
end;
$$;
