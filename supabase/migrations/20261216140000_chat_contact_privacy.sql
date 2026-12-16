create table public.chat_contact_settings (
    singleton boolean primary key default true check (singleton),
    enabled boolean not null default true
);

insert into public.chat_contact_settings default values;

alter table public.chat_contact_settings enable row level security;
revoke all on public.chat_contact_settings from public, anon, authenticated, service_role;
grant select, update on public.chat_contact_settings to service_role;

-- Preserve previously hidden website contact details during the upgrade.
update public.portfolio_profiles p
set contact_visible = false
where p.contact_visible
  and exists (
    select from public.ai_pii_settings s where s.singleton and s.active_redaction_enabled
  );

create or replace function public.complete_resume_preparation(
    p_ingestion_id uuid,
    p_chunks jsonb,
    p_pii_redaction_enabled boolean default false
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
    active_id uuid;
begin
    if jsonb_typeof(p_chunks) is distinct from 'array'
       or jsonb_array_length(p_chunks) = 0 then
        raise exception 'At least one preview chunk is required' using errcode = '22023';
    end if;

    active_id := (select distinct c.ingestion_id from public.resume_chunks c);
    update public.ingestion_attempts
    set status = 'prepared',
        chunk_count = jsonb_array_length(p_chunks),
        finished_at = statement_timestamp(),
        expected_active_ingestion_id = active_id,
        redacted_preview = true,
        review_stage = 'editing',
        approved_content_hash = null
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
        'contents', contents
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
begin
    if p_public_pdf_approved is null then
        raise sqlstate 'PT400' using message = 'Choose whether visitors may view the original CV PDF.';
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
begin
    lock table public.resume_chunks in share row exclusive mode;

    if p_public_pdf_approved is null
       or jsonb_typeof(p_profile) is distinct from 'object'
       or octet_length(p_profile::text) > 65536 then
        raise sqlstate 'PT400' using message = 'The profile or original CV access choice is invalid';
    end if;

    select * into attempt from public.ingestion_attempts where id = p_ingestion_id for update;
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

    return jsonb_build_object('status', 'published', 'chunkCount', published_count);
end;
$$;

create or replace function public.read_active_portfolio_profile()
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
    select jsonb_build_object(
        'status', case
            when active.ingestion_id is null then 'no_resume'
            when p.ingestion_id is null then 'profile_pending'
            else 'published'
        end,
        'activeResumeId', active.ingestion_id,
        'profile', p.profile,
        'portraitVisible', coalesce(p.portrait_visible, false),
        'contactVisible', coalesce(p.contact_visible, false),
        'repositoryLinkVisible', coalesce(p.repository_link_visible, true)
    )
    from (
        select (
            select distinct c.ingestion_id
            from public.resume_chunks as c
            join public.ingestion_attempts as a on a.id = c.ingestion_id
            where a.status = 'published' and a.reviewed_content_hash is not null
        ) as ingestion_id
    ) as active
    left join public.portfolio_profiles as p using (ingestion_id);
$$;

drop function public.set_active_portfolio_contact_settings(uuid, jsonb, boolean);
drop function public.save_pii_redaction_settings(boolean);
drop function public.read_pii_redaction_settings();
drop table public.ai_pii_settings;
alter table public.ingestion_attempts drop column pii_redaction_enabled;
