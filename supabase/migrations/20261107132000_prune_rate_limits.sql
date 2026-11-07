create function public.prune_rate_limits(p_retention_days integer)
returns bigint
language plpgsql
security invoker
set search_path = ''
as $$
declare
    deleted_count bigint;
begin
    if p_retention_days is null or p_retention_days not between 1 and 365 then
        raise exception 'Retention must be between 1 and 365 days' using errcode = '22023';
    end if;

    delete from public.rate_limits
    where created_at < statement_timestamp() - make_interval(days => p_retention_days);
    get diagnostics deleted_count = row_count;
    return deleted_count;
end;
$$;

revoke all on function public.prune_rate_limits(integer) from public, anon, authenticated, service_role;
grant execute on function public.prune_rate_limits(integer) to service_role;
