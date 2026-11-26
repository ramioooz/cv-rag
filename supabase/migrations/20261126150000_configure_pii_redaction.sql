create table public.ai_pii_settings (
    singleton boolean primary key default true check (singleton),
    active_redaction_enabled boolean not null default false,
    pending_redaction_enabled boolean,
    updated_at timestamptz not null default now()
);

insert into public.ai_pii_settings(singleton, active_redaction_enabled)
values (true, false);

alter table public.ai_pii_settings enable row level security;
revoke all on public.ai_pii_settings from public, anon, authenticated, service_role;
grant select, update on public.ai_pii_settings to service_role;

alter table public.ingestion_attempts
    add column pii_redaction_enabled boolean not null default false;

create function public.read_pii_redaction_settings()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
    select jsonb_build_object(
        'active', active_redaction_enabled,
        'pending', pending_redaction_enabled
    )
    from public.ai_pii_settings
    where singleton;
$$;

create function public.save_pii_redaction_settings(p_enabled boolean)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare result jsonb;
begin
    if p_enabled is null then
        raise sqlstate 'PT400' using message = 'Choose whether PII redaction is enabled.';
    end if;

    update public.ai_pii_settings
    set pending_redaction_enabled = case
            when p_enabled = active_redaction_enabled then null
            else p_enabled
        end,
        updated_at = now()
    where singleton;

    select public.read_pii_redaction_settings() into result;
    return result;
end;
$$;

revoke all on function public.read_pii_redaction_settings(),
    public.save_pii_redaction_settings(boolean)
from public, anon, authenticated, service_role;
grant execute on function public.read_pii_redaction_settings(),
    public.save_pii_redaction_settings(boolean)
to service_role;

drop function public.complete_resume_preparation(uuid, jsonb);
create function public.complete_resume_preparation(
    p_ingestion_id uuid,
    p_chunks jsonb,
    p_pii_redaction_enabled boolean
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
    active_id uuid;
    effective_redaction boolean;
begin
    if p_pii_redaction_enabled is null
       or jsonb_typeof(p_chunks) is distinct from 'array'
       or jsonb_array_length(p_chunks) = 0 then
        raise exception 'A valid PII setting and at least one preview chunk are required' using errcode = '22023';
    end if;

    select coalesce(pending_redaction_enabled, active_redaction_enabled)
    into effective_redaction
    from public.ai_pii_settings
    where singleton;
    if effective_redaction is distinct from p_pii_redaction_enabled then
        raise sqlstate 'PT409' using message = 'PII settings changed during résumé preparation. Prepare the résumé again.';
    end if;

    active_id := (select distinct c.ingestion_id from public.resume_chunks c);
    update public.ingestion_attempts
    set status = 'prepared',
        chunk_count = jsonb_array_length(p_chunks),
        finished_at = statement_timestamp(),
        expected_active_ingestion_id = active_id,
        redacted_preview = true,
        review_stage = 'editing',
        approved_content_hash = null,
        pii_redaction_enabled = p_pii_redaction_enabled
    where id = p_ingestion_id and status = 'processing';
    if not found then
        raise sqlstate 'PT409' using message = 'This ingestion attempt cannot be prepared';
    end if;

    insert into public.prepared_resume_chunks(ingestion_id, chunk_index, content, metadata)
    select p_ingestion_id, (c.ordinality - 1)::integer, c.value->>'content',
           coalesce(c.value->'metadata', '{}'::jsonb)
    from jsonb_array_elements(p_chunks) with ordinality c(value, ordinality);

    return jsonb_build_object('ingestionId', p_ingestion_id, 'expectedActiveIngestionId', active_id);
end;
$$;

revoke all on function public.complete_resume_preparation(uuid, jsonb, boolean)
from public, anon, authenticated, service_role;
grant execute on function public.complete_resume_preparation(uuid, jsonb, boolean)
to service_role;

create or replace function public.read_prepared_resume_for_profile(p_ingestion_id uuid)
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
    select jsonb_agg(content order by chunk_index) into contents
    from public.prepared_resume_chunks where ingestion_id = p_ingestion_id;
    if attempt.id is null or attempt.status <> 'prepared'
       or attempt.review_stage is distinct from 'profile_review'
       or attempt.expected_active_ingestion_id is distinct from (select distinct ingestion_id from public.resume_chunks)
       or jsonb_array_length(contents) is distinct from attempt.chunk_count
       or attempt.approved_content_hash is distinct from sha256(convert_to(contents::text, 'UTF8')) then
        raise sqlstate 'PT409' using message = 'Approved prepared résumé is unavailable for profile review';
    end if;
    return jsonb_build_object(
        'ingestionId', p_ingestion_id,
        'reviewStage', attempt.review_stage,
        'contents', contents,
        'piiRedactionEnabled', attempt.pii_redaction_enabled
    );
end;
$$;

create or replace function public.publish_portfolio_profile_with_access(
    p_ingestion_id uuid,
    p_profile jsonb,
    p_public_pdf_approved boolean
)
returns void
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare active_redaction boolean;
begin
    if p_public_pdf_approved is null then
        raise sqlstate 'PT400' using message = 'Choose whether visitors may view the original CV PDF.';
    end if;
    select active_redaction_enabled into active_redaction
    from public.ai_pii_settings where singleton;
    if active_redaction and p_profile ? 'contact'
       and coalesce(p_profile->'contact', '{}'::jsonb) <> '{}'::jsonb then
        raise sqlstate 'PT400' using message = 'Public contact details are unavailable while PII redaction is active.';
    end if;

    perform public.publish_portfolio_profile(p_ingestion_id, p_profile);
    update public.ingestion_attempts
    set public_download_approved = p_public_pdf_approved
    where id = p_ingestion_id;
end;
$$;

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
    effective_redaction boolean;
begin
    lock table public.resume_chunks in share row exclusive mode;

    if p_public_pdf_approved is null
       or jsonb_typeof(p_profile) is distinct from 'object'
       or octet_length(p_profile::text) > 65536 then
        raise sqlstate 'PT400' using message = 'The profile or original CV access choice is invalid';
    end if;

    select * into attempt from public.ingestion_attempts where id = p_ingestion_id for update;
    select coalesce(pending_redaction_enabled, active_redaction_enabled)
    into effective_redaction from public.ai_pii_settings where singleton;
    if attempt.pii_redaction_enabled is distinct from effective_redaction then
        raise sqlstate 'PT409' using message = 'PII settings changed after résumé preparation. Prepare the résumé again.';
    end if;
    if attempt.pii_redaction_enabled and p_profile ? 'contact'
       and coalesce(p_profile->'contact', '{}'::jsonb) <> '{}'::jsonb then
        raise sqlstate 'PT400' using message = 'Public contact details are unavailable while PII redaction is enabled.';
    end if;

    select c.dimensions into dimensions
    from public.ai_embedding_configurations c
    where c.id = attempt.embedding_configuration_id;
    select jsonb_agg(content order by chunk_index) into contents
    from public.prepared_resume_chunks where ingestion_id = p_ingestion_id;

    if attempt.id is null or attempt.status <> 'prepared'
       or attempt.review_stage is distinct from 'profile_review'
       or attempt.expected_active_ingestion_id is distinct from (select distinct ingestion_id from public.resume_chunks)
       or jsonb_array_length(contents) is distinct from attempt.chunk_count
       or attempt.approved_content_hash is distinct from sha256(convert_to(contents::text, 'UTF8'))
       or exists (
            select from public.prepared_resume_chunks c
            where c.ingestion_id = p_ingestion_id
              and (c.embedding is null
                   or extensions.vector_dims(c.embedding) is distinct from dimensions
                   or extensions.vector_norm(c.embedding) = 0)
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

    update public.ai_pii_settings
    set active_redaction_enabled = attempt.pii_redaction_enabled,
        pending_redaction_enabled = case
            when pending_redaction_enabled = attempt.pii_redaction_enabled then null
            else pending_redaction_enabled
        end,
        updated_at = now()
    where singleton;

    delete from public.semantic_answer_cache where true;
    return jsonb_build_object('status', 'published', 'chunkCount', published_count);
end;
$$;
