create table public.portfolio_analytics_events (
    id bigint generated always as identity primary key,
    occurred_at timestamptz not null default statement_timestamp(),
    visitor_id uuid,
    session_id uuid,
    source text not null check (source in ('public', 'admin')),
    event_type text not null check (event_type in ('page_view', 'chat_request', 'embedding_request', 'rate_limit')),
    page_key text check (page_key in ('home', 'experience', 'projects', 'education', 'skills', 'contact', 'other')),
    provider text check (length(provider) between 1 and 64),
    model text check (length(model) between 1 and 128),
    outcome text check (outcome in ('success', 'failure', 'denied', 'cache_hit')),
    input_tokens bigint check (input_tokens >= 0),
    output_tokens bigint check (output_tokens >= 0),
    constraint analytics_page_shape check (
        (event_type = 'page_view' and source = 'public' and visitor_id is not null
            and session_id is not null and page_key is not null and provider is null
            and model is null and outcome is null and input_tokens is null and output_tokens is null)
        or (event_type <> 'page_view' and page_key is null)
    ),
    constraint analytics_public_visitor check (source <> 'public' or visitor_id is not null)
);

create index portfolio_analytics_events_time_idx on public.portfolio_analytics_events (occurred_at desc);
create index portfolio_analytics_events_visitor_time_idx on public.portfolio_analytics_events (visitor_id, occurred_at desc)
    where visitor_id is not null;
create index portfolio_analytics_events_type_time_idx on public.portfolio_analytics_events (event_type, occurred_at desc);

alter table public.portfolio_analytics_events enable row level security;
revoke all on public.portfolio_analytics_events from public, anon, authenticated, service_role;
grant select, insert, delete on public.portfolio_analytics_events to service_role;
revoke all on sequence public.portfolio_analytics_events_id_seq from public, anon, authenticated, service_role;
grant usage on sequence public.portfolio_analytics_events_id_seq to service_role;

create function public.prune_portfolio_analytics(p_retention_days integer)
returns bigint language plpgsql security invoker set search_path = '' as $$
declare deleted_count bigint;
begin
    if p_retention_days is null or p_retention_days not between 1 and 365 then
        raise exception 'Retention must be between 1 and 365 days' using errcode = '22023';
    end if;
    delete from public.portfolio_analytics_events
    where occurred_at < statement_timestamp() - make_interval(days => p_retention_days);
    get diagnostics deleted_count = row_count;
    return deleted_count;
end;
$$;
revoke all on function public.prune_portfolio_analytics(integer) from public, anon, authenticated, service_role;
grant execute on function public.prune_portfolio_analytics(integer) to service_role;
