alter table public.ingestion_attempts add column publication_failed_at timestamptz;

create function public.complete_resume_preparation(p_ingestion_id uuid, p_chunks jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
    active_id uuid;
begin
    if jsonb_typeof(p_chunks) is distinct from 'array' then
        raise exception 'Expected an array of preview chunks' using errcode = '22023';
    end if;
    if jsonb_array_length(p_chunks) = 0 then
        raise exception 'At least one preview chunk is required' using errcode = '22023';
    end if;

    active_id := (select distinct c.ingestion_id from public.resume_chunks as c);
    update public.ingestion_attempts
    set status = 'prepared',
        chunk_count = jsonb_array_length(p_chunks),
        finished_at = statement_timestamp(),
        expected_active_ingestion_id = active_id,
        redacted_preview = true
    where id = p_ingestion_id and status = 'processing';
    if not found then
        raise sqlstate 'PT409' using message = 'This ingestion attempt cannot be prepared';
    end if;

    insert into public.prepared_resume_chunks (ingestion_id, chunk_index, content, metadata)
    select p_ingestion_id, (c.ordinality - 1)::integer, c.value->>'content',
           coalesce(c.value->'metadata', '{}'::jsonb)
    from jsonb_array_elements(p_chunks) with ordinality as c(value, ordinality);

    return jsonb_build_object('ingestionId', p_ingestion_id, 'expectedActiveIngestionId', active_id);
end;
$$;

create function public.record_resume_ingestion_failure(
    p_ingestion_id uuid, p_phase text, p_error_summary text
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
    if p_phase = 'preparation' then
        update public.ingestion_attempts
        set status = 'failed', finished_at = statement_timestamp(), error_summary = left(p_error_summary, 240)
        where id = p_ingestion_id and status = 'processing';
    elsif p_phase = 'publication' then
        update public.ingestion_attempts
        set publication_failed_at = statement_timestamp(), error_summary = left(p_error_summary, 240)
        where id = p_ingestion_id and status = 'prepared';
    end if;
end;
$$;

create or replace function public.publish_reviewed_resume(p_ingestion_id uuid, p_contents jsonb, p_embeddings jsonb)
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
    set reviewed_content_hash = sha256(convert_to(p_contents::text, 'UTF8')),
        publication_failed_at = null,
        error_summary = null
    where id = p_ingestion_id;
    return published_count;
end;
$$;

revoke all on function public.complete_resume_preparation(uuid, jsonb),
    public.record_resume_ingestion_failure(uuid, text, text)
from public, anon, authenticated, service_role;
grant execute on function public.complete_resume_preparation(uuid, jsonb),
    public.record_resume_ingestion_failure(uuid, text, text)
to service_role;
