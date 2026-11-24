alter table public.portfolio_profiles
    add column portrait_visible boolean not null default false;

-- Existing published photos were already public. Preserve that behavior for them.
update public.portfolio_profiles
set portrait_visible = profile ? 'portrait'
where profile ? 'portrait';

create or replace function public.publish_portfolio_profile(p_ingestion_id uuid, p_profile jsonb)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
    lock table public.resume_chunks in share row exclusive mode;

    if p_ingestion_id is null or p_ingestion_id is distinct from
        (public.read_active_portfolio_profile()->>'activeResumeId')::uuid then
        raise sqlstate 'PT409' using message = 'The active resume changed. Review the profile again.';
    end if;

    insert into public.portfolio_profiles (ingestion_id, profile)
    values (p_ingestion_id, p_profile)
    on conflict (ingestion_id) do update
    set portrait_visible = case
            when portfolio_profiles.profile->>'portrait' is distinct from excluded.profile->>'portrait' then false
            else portfolio_profiles.portrait_visible
        end,
        profile = excluded.profile
    where portfolio_profiles.profile is distinct from excluded.profile;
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
        'portraitVisible', coalesce(p.portrait_visible, false)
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

create function public.set_active_portfolio_portrait_visibility(p_ingestion_id uuid, p_visible boolean)
returns void
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare current_profile jsonb;
begin
    lock table public.resume_chunks in share row exclusive mode;
    if p_visible is null then
        raise sqlstate 'PT400' using message = 'Choose whether to show the profile photo publicly.';
    end if;
    if p_ingestion_id is null or p_ingestion_id is distinct from
        (public.read_active_portfolio_profile()->>'activeResumeId')::uuid then
        raise sqlstate 'PT409' using message = 'The active profile changed. Refresh and try again.';
    end if;

    select profile into current_profile
    from public.portfolio_profiles
    where ingestion_id = p_ingestion_id
    for update;
    if not found then
        raise sqlstate 'PT409' using message = 'The active profile changed. Refresh and try again.';
    end if;
    if p_visible and not (current_profile ? 'portrait') then
        raise sqlstate 'PT400' using message = 'Upload and publish a profile photo before enabling visibility.';
    end if;

    update public.portfolio_profiles
    set portrait_visible = p_visible
    where ingestion_id = p_ingestion_id;
end;
$$;

revoke all on function public.read_active_portfolio_profile(),
    public.publish_portfolio_profile(uuid, jsonb),
    public.set_active_portfolio_portrait_visibility(uuid, boolean)
from public, anon, authenticated, service_role;
grant execute on function public.read_active_portfolio_profile(),
    public.publish_portfolio_profile(uuid, jsonb),
    public.set_active_portfolio_portrait_visibility(uuid, boolean)
to service_role;
