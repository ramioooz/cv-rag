alter table public.ingestion_attempts
    add column redacted_preview boolean not null default false,
    add column reviewed_content_hash bytea;

create function public.stage_redacted_resume_preview(p_filename text, p_storage_path text, p_chunks jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
    result jsonb;
begin
    result := public.stage_resume_preview(p_filename, p_storage_path, p_chunks);
    update public.ingestion_attempts
    set redacted_preview = true
    where id = (result->>'ingestionId')::uuid;
    return result;
end;
$$;

create function public.read_reviewed_resume(p_ingestion_id uuid, p_contents jsonb)
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
    attempt public.ingestion_attempts%rowtype;
    result jsonb;
begin
    select * into attempt from public.ingestion_attempts where id = p_ingestion_id;
    if not found or not attempt.redacted_preview then
        raise sqlstate 'PT409' using message = 'Prepare a sanitized preview before publishing';
    end if;

    if jsonb_typeof(p_contents) is distinct from 'array' then
        raise sqlstate 'PT409' using message = 'Reviewed chunks are required';
    end if;
    if jsonb_array_length(p_contents) <> attempt.chunk_count or exists (
        select from jsonb_array_elements(p_contents) as c(value)
        where jsonb_typeof(c.value) <> 'string' or btrim(c.value #>> '{}') = ''
    ) then
        raise sqlstate 'PT409' using message = 'Reviewed chunks do not match the preview';
    end if;

    if attempt.status = 'published' and attempt.reviewed_content_hash is distinct from
        sha256(convert_to(p_contents::text, 'UTF8')) then
        raise sqlstate 'PT409' using message = 'A different revision was already published';
    end if;

    result := public.read_resume_publication(p_ingestion_id);
    return result - 'contents';
end;
$$;

create function public.publish_reviewed_resume(p_ingestion_id uuid, p_contents jsonb, p_embeddings jsonb)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
    state jsonb;
    published_count integer;
begin
    -- Serialize validation, corrections, vector writes, and publication.
    lock table public.resume_chunks in share row exclusive mode;
    state := public.read_reviewed_resume(p_ingestion_id, p_contents);
    if state->>'status' = 'published' then
        return (state->>'chunkCount')::integer;
    end if;

    update public.prepared_resume_chunks as c
    set content = reviewed.value
    from jsonb_array_elements_text(p_contents) with ordinality as reviewed(value, ordinality)
    where c.ingestion_id = p_ingestion_id and c.chunk_index = reviewed.ordinality - 1;

    published_count := public.publish_resume_preview(p_ingestion_id, p_embeddings);
    update public.ingestion_attempts
    set reviewed_content_hash = sha256(convert_to(p_contents::text, 'UTF8'))
    where id = p_ingestion_id;
    return published_count;
end;
$$;

revoke all on function public.stage_redacted_resume_preview(text, text, jsonb),
    public.read_reviewed_resume(uuid, jsonb), public.publish_reviewed_resume(uuid, jsonb, jsonb)
    from public, anon, authenticated, service_role;
grant execute on function public.stage_redacted_resume_preview(text, text, jsonb),
    public.read_reviewed_resume(uuid, jsonb), public.publish_reviewed_resume(uuid, jsonb, jsonb)
    to service_role;
