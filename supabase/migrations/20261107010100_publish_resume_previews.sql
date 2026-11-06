create function public.read_resume_publication(p_ingestion_id uuid)
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
    attempt public.ingestion_attempts%rowtype;
    contents jsonb;
begin
    select * into attempt from public.ingestion_attempts where id = p_ingestion_id;
    if found and attempt.status = 'published' then
        return jsonb_build_object('status', 'published', 'chunkCount', attempt.chunk_count);
    end if;

    if not found or attempt.status <> 'prepared' or attempt.chunk_count < 1
       or attempt.expected_active_ingestion_id is distinct from
          (select distinct c.ingestion_id from public.resume_chunks as c) then
        raise sqlstate 'PT409' using message = 'Preview is stale or unavailable';
    end if;

    select jsonb_agg(c.content order by c.chunk_index) into contents
    from public.prepared_resume_chunks as c where c.ingestion_id = p_ingestion_id;
    if jsonb_array_length(contents) is distinct from attempt.chunk_count then
        raise sqlstate 'PT409' using message = 'Preview is incomplete';
    end if;
    return jsonb_build_object('status', 'prepared', 'contents', contents);
end;
$$;

create function public.publish_resume_preview(p_ingestion_id uuid, p_embeddings jsonb)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
    attempt public.ingestion_attempts%rowtype;
    updated_count integer;
begin
    -- Use the same lock order as replace_chunks, including for repeated requests.
    lock table public.resume_chunks in share row exclusive mode;
    select * into attempt from public.ingestion_attempts where id = p_ingestion_id for update;
    if found and attempt.status = 'published' then
        return attempt.chunk_count;
    end if;

    if not found or attempt.status <> 'prepared' or attempt.chunk_count < 1
       or attempt.expected_active_ingestion_id is distinct from
          (select distinct c.ingestion_id from public.resume_chunks as c) then
        raise sqlstate 'PT409' using message = 'Preview is stale or unavailable';
    end if;

    if jsonb_typeof(p_embeddings) is distinct from 'array' then
        raise exception 'Expected an array of embeddings' using errcode = '22023';
    end if;
    if jsonb_array_length(p_embeddings) <> attempt.chunk_count then
        raise exception 'Expected one embedding per chunk' using errcode = '22023';
    end if;

    update public.prepared_resume_chunks as c
    set embedding = e.value::text::extensions.vector(768)
    from jsonb_array_elements(p_embeddings) with ordinality as e(value, ordinality)
    where c.ingestion_id = p_ingestion_id and c.chunk_index = e.ordinality - 1;

    get diagnostics updated_count = row_count;
    if updated_count <> attempt.chunk_count or exists (
        select from public.prepared_resume_chunks as c
        where c.ingestion_id = p_ingestion_id
          and (c.embedding is null or extensions.vector_norm(c.embedding) = 0)
    ) then
        raise exception 'Missing or invalid embeddings' using errcode = '22023';
    end if;
    return public.replace_chunks(p_ingestion_id, attempt.expected_active_ingestion_id);
end;
$$;

revoke all on function public.read_resume_publication(uuid), public.publish_resume_preview(uuid, jsonb)
    from public, anon, authenticated, service_role;
grant execute on function public.read_resume_publication(uuid), public.publish_resume_preview(uuid, jsonb)
    to service_role;
