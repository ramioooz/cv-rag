create function public.match_chunks(
    p_query_embedding extensions.vector,
    p_min_similarity double precision,
    p_match_count integer
)
returns table (
    id uuid,
    ingestion_id uuid,
    chunk_index integer,
    content text,
    metadata jsonb,
    similarity double precision
)
language plpgsql
stable
security invoker
set search_path = ''
as $$
begin
    if p_query_embedding is null
       or extensions.vector_dims(p_query_embedding) <> 768
       or extensions.vector_norm(p_query_embedding) = 0 then
        raise exception 'Query embedding must be a nonzero 768-dimensional vector'
            using errcode = '22023';
    end if;

    if p_min_similarity is null
       or p_min_similarity not between -1 and 1
       or p_match_count is null
       or p_match_count < 1 then
        raise exception 'A similarity threshold from -1 to 1 and a positive match count are required'
            using errcode = '22023';
    end if;

    return query
    select scored.id, scored.ingestion_id, scored.chunk_index,
           scored.content, scored.metadata, scored.similarity
    from (
        select c.id, c.ingestion_id, c.chunk_index, c.content, c.metadata,
               1 - (c.embedding operator(extensions.<=>) p_query_embedding) as similarity
        from public.resume_chunks as c
    ) as scored
    where scored.similarity between p_min_similarity and 1
    order by scored.similarity desc, scored.chunk_index, scored.id
    limit p_match_count;
end;
$$;

create function public.replace_chunks(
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

    delete from public.resume_chunks;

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

revoke all on function public.match_chunks(extensions.vector, double precision, integer)
    from public, anon, authenticated, service_role;
grant execute on function public.match_chunks(extensions.vector, double precision, integer)
    to service_role;

revoke all on function public.replace_chunks(uuid, uuid)
    from public, anon, authenticated, service_role;
grant execute on function public.replace_chunks(uuid, uuid)
    to service_role;
