create table public.admin_provider_test_readiness (
    test_kind text primary key check (test_kind in ('chat','embedding')),
    fingerprint text not null check (fingerprint ~ '^[A-Za-z0-9_-]{43}$'),
    tested_at timestamptz not null default now()
);
alter table public.admin_provider_test_readiness enable row level security;
revoke all on public.admin_provider_test_readiness from public,anon,authenticated,service_role;

create or replace function public.read_admin_provider_test_readiness()
returns jsonb language sql stable security definer set search_path='' as $$
    select coalesce(jsonb_object_agg(test_kind,jsonb_build_object(
        'fingerprint',fingerprint,'testedAt',tested_at
    )), '{}'::jsonb)
    from public.admin_provider_test_readiness;
$$;

create or replace function public.record_admin_provider_test_readiness(p_test_kind text,p_fingerprint text)
returns boolean language plpgsql volatile security definer set search_path='' as $$
begin
    if p_test_kind is null or p_test_kind not in ('chat','embedding')
       or p_fingerprint is null or p_fingerprint !~ '^[A-Za-z0-9_-]{43}$' then
        return false;
    end if;
    insert into public.admin_provider_test_readiness(test_kind,fingerprint,tested_at)
    values(p_test_kind,p_fingerprint,now())
    on conflict(test_kind) do update
        set fingerprint=excluded.fingerprint,tested_at=excluded.tested_at;
    return true;
end;
$$;

revoke all on function public.read_admin_provider_test_readiness(),
    public.record_admin_provider_test_readiness(text,text) from public,anon,authenticated,service_role;
grant execute on function public.read_admin_provider_test_readiness(),
    public.record_admin_provider_test_readiness(text,text) to service_role;
