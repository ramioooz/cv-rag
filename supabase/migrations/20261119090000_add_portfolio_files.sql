insert into storage.buckets (id, name, public)
values ('files', 'files', false)
on conflict (id) do update set public = false;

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

    if p_profile ? 'portrait' then
        if jsonb_typeof(p_profile->'portrait') <> 'string'
            or p_profile->>'portrait' !~ (
                '^portraits/' || p_ingestion_id::text ||
                '/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\.jpg$'
            )
            or not exists (
                select 1 from storage.objects as o
                where o.bucket_id = 'files' and o.name = p_profile->>'portrait'
            ) then
            raise sqlstate 'PT400' using message = 'Choose a portrait uploaded for the active resume.';
        end if;
    end if;

    insert into public.portfolio_profiles (ingestion_id, profile)
    values (p_ingestion_id, p_profile)
    on conflict (ingestion_id) do update
    set profile = excluded.profile
    where portfolio_profiles.profile is distinct from excluded.profile;
end;
$$;
