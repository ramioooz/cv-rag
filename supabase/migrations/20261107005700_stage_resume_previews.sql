insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('resumes', 'resumes', false, 4194304, array['application/pdf'])
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

alter table public.prepared_resume_chunks alter column embedding drop not null;

alter table public.ingestion_attempts
    add column storage_path text,
    add column expected_active_ingestion_id uuid references public.ingestion_attempts (id);

create function public.stage_resume_preview(
    p_filename text,
    p_storage_path text,
    p_chunks jsonb
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
    active_id uuid;
    attempt_id uuid;
begin
    if jsonb_typeof(p_chunks) is distinct from 'array' then
        raise exception 'Expected an array of preview chunks' using errcode = '22023';
    end if;
    if jsonb_array_length(p_chunks) = 0 then
        raise exception 'At least one preview chunk is required' using errcode = '22023';
    end if;

    active_id := (select distinct c.ingestion_id from public.resume_chunks as c);

    insert into public.ingestion_attempts (
        filename, storage_path, status, chunk_count, finished_at, expected_active_ingestion_id
    )
    values (
        p_filename, p_storage_path, 'prepared', jsonb_array_length(p_chunks), statement_timestamp(), active_id
    )
    returning id into attempt_id;

    insert into public.prepared_resume_chunks (ingestion_id, chunk_index, content, metadata)
    select attempt_id, (c.ordinality - 1)::integer, c.value->>'content',
           coalesce(c.value->'metadata', '{}'::jsonb)
    from jsonb_array_elements(p_chunks) with ordinality as c(value, ordinality);

    return jsonb_build_object('ingestionId', attempt_id, 'expectedActiveIngestionId', active_id);
end;
$$;

revoke all on function public.stage_resume_preview(text, text, jsonb)
    from public, anon, authenticated, service_role;
grant execute on function public.stage_resume_preview(text, text, jsonb)
    to service_role;
