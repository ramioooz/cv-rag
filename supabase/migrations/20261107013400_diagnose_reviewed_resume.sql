create function public.diagnose_reviewed_resume(
    p_query_embedding extensions.vector,
    p_min_similarity double precision,
    p_match_count integer
)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
    select jsonb_build_object(
        'activeResumeId', (
            select distinct c.ingestion_id
            from public.resume_chunks as c
            join public.ingestion_attempts as a on a.id = c.ingestion_id
            where a.status = 'published' and a.reviewed_content_hash is not null
        ),
        'chunks', coalesce((
            select jsonb_agg(m order by m.similarity desc, m.chunk_index, m.id)
            from public.match_reviewed_chunks(p_query_embedding, p_min_similarity, p_match_count) as m
        ), '[]'::jsonb)
    );
$$;

revoke all on function public.diagnose_reviewed_resume(extensions.vector, double precision, integer)
    from public, anon, authenticated, service_role;
grant execute on function public.diagnose_reviewed_resume(extensions.vector, double precision, integer)
    to service_role;
