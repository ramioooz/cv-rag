create function public.match_reviewed_chunks(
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
language sql
stable
security invoker
set search_path = ''
as $$
    select matched.*
    from public.match_chunks(p_query_embedding, p_min_similarity, p_match_count) as matched
    join public.ingestion_attempts as attempt on attempt.id = matched.ingestion_id
    where attempt.status = 'published' and attempt.reviewed_content_hash is not null
    order by matched.similarity desc, matched.chunk_index, matched.id;
$$;

revoke all on function public.match_reviewed_chunks(extensions.vector, double precision, integer)
    from public, anon, authenticated, service_role;
grant execute on function public.match_reviewed_chunks(extensions.vector, double precision, integer)
    to service_role;
