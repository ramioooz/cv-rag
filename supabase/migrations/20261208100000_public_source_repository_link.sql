alter table public.portfolio_profiles
    add column repository_link_visible boolean not null default true;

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
        'contactVisible', coalesce(p.contact_visible, false)
            and not coalesce((select s.active_redaction_enabled from public.ai_pii_settings s where s.singleton), false),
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

create function public.set_active_portfolio_repository_link_visibility(
    p_ingestion_id uuid,
    p_visible boolean
)
returns void
language plpgsql
volatile
security invoker
set search_path = ''
as $$
begin
    lock table public.resume_chunks in share row exclusive mode;
    if p_visible is null then
        raise sqlstate 'PT400' using message = 'Choose whether the source repository link may be shown publicly.';
    end if;
    if p_ingestion_id is null or p_ingestion_id is distinct from
        (public.read_active_portfolio_profile()->>'activeResumeId')::uuid then
        raise sqlstate 'PT409' using message = 'The active profile changed. Refresh and try again.';
    end if;

    update public.portfolio_profiles
    set repository_link_visible = p_visible
    where ingestion_id = p_ingestion_id;
    if not found then
        raise sqlstate 'PT409' using message = 'Publish a profile before editing this setting.';
    end if;
end;
$$;

revoke all on function public.read_active_portfolio_profile(),
    public.set_active_portfolio_repository_link_visibility(uuid, boolean)
from public, anon, authenticated, service_role;
grant execute on function public.read_active_portfolio_profile(),
    public.set_active_portfolio_repository_link_visibility(uuid, boolean)
to service_role;
