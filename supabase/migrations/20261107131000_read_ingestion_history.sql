create function public.read_resume_ingestion_history()
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
    select jsonb_build_object(
        'active', (
            select jsonb_build_object(
                'id', a.id, 'filename', a.filename, 'chunk_count', a.chunk_count, 'published_at', a.published_at
            )
            from public.ingestion_attempts as a
            where a.id = (select distinct r.ingestion_id from public.resume_chunks as r)
        ),
        'attempts', coalesce((
            select jsonb_agg(to_jsonb(recent) order by recent.created_at desc, recent.id desc)
            from (
                select id, filename, status, chunk_count, error_summary,
                       created_at, finished_at, published_at, publication_failed_at
                from public.ingestion_attempts
                order by created_at desc, id desc
                limit 10
            ) as recent
        ), '[]'::jsonb)
    );
$$;

revoke all on function public.read_resume_ingestion_history() from public, anon, authenticated, service_role;
grant execute on function public.read_resume_ingestion_history() to service_role;
