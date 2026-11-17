create table public.portfolio_profiles (
    ingestion_id uuid primary key references public.ingestion_attempts (id) on delete cascade,
    profile jsonb not null check (
        jsonb_typeof(profile) = 'object' and octet_length(profile::text) <= 65536
    )
);

alter table public.portfolio_profiles enable row level security;
revoke all on table public.portfolio_profiles from public, anon, authenticated, service_role;
grant select, insert, update on table public.portfolio_profiles to service_role;

create function public.read_active_portfolio_profile()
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
        'profile', p.profile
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

create function public.publish_portfolio_profile(p_ingestion_id uuid, p_profile jsonb)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
    -- Use the same lock as reviewed résumé publication so the active version stays fixed.
    lock table public.resume_chunks in share row exclusive mode;

    if p_ingestion_id is null or p_ingestion_id is distinct from
        (public.read_active_portfolio_profile()->>'activeResumeId')::uuid then
        raise sqlstate 'PT409' using message = 'The active resume changed. Review the profile again.';
    end if;

    insert into public.portfolio_profiles (ingestion_id, profile)
    values (p_ingestion_id, p_profile)
    on conflict (ingestion_id) do update
    set profile = excluded.profile
    where portfolio_profiles.profile is distinct from excluded.profile;
end;
$$;

revoke all on function public.read_active_portfolio_profile(),
    public.publish_portfolio_profile(uuid, jsonb)
from public, anon, authenticated, service_role;
grant execute on function public.read_active_portfolio_profile(),
    public.publish_portfolio_profile(uuid, jsonb)
to service_role;
