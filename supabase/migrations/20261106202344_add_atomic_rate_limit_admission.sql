create function public.check_rate_limit(
    p_ip_hash text,
    p_max integer,
    p_window interval
)
returns boolean
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
    checked_at timestamptz;
    window_start timestamptz;
    recent_requests bigint;
begin
    if p_ip_hash is null or btrim(p_ip_hash) = ''
       or p_max is null or p_max < 1
       or p_window is null or not isfinite(p_window) then
        raise exception 'A visitor hash, positive limit, and finite window are required'
            using errcode = '22023';
    end if;

    -- A fresh snapshot after waiting must see the previous admission.
    if current_setting('transaction_isolation') <> 'read committed' then
        raise exception 'Rate-limit admission requires READ COMMITTED';
    end if;

    perform pg_advisory_xact_lock(
        hashtextextended('portfolio:rate-limit:' || p_ip_hash, 0)
    );

    checked_at := clock_timestamp();
    window_start := checked_at - p_window;

    if window_start >= checked_at then
        raise exception 'The rate-limit window must be positive'
            using errcode = '22023';
    end if;

    select count(*) into recent_requests
    from public.rate_limits as r
    where r.ip_hash = p_ip_hash
      and r.created_at > window_start;

    if recent_requests >= p_max then
        return false;
    end if;

    insert into public.rate_limits (ip_hash, created_at)
    values (p_ip_hash, checked_at);

    return true;
end;
$$;

revoke all on function public.check_rate_limit(text, integer, interval)
    from public, anon, authenticated, service_role;

grant execute on function public.check_rate_limit(text, integer, interval)
    to service_role;
