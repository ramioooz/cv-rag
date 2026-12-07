create or replace function public.reset_portfolio_analytics()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare deleted_count integer;
begin
    delete from public.portfolio_analytics_events where id is not null;
    get diagnostics deleted_count = row_count;
    return jsonb_build_object('deletedCount', deleted_count);
end;
$$;

revoke all on function public.reset_portfolio_analytics() from public, anon, authenticated, service_role;
grant execute on function public.reset_portfolio_analytics() to service_role;
