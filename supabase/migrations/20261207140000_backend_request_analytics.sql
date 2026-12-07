drop function if exists public.read_portfolio_analytics(timestamptz, timestamptz, text, text, integer, integer, text);

delete from public.portfolio_analytics_events where event_type = 'page_view';

drop index if exists public.portfolio_analytics_events_visitor_time_idx;
drop index if exists public.portfolio_analytics_events_page_time_idx;

alter table public.portfolio_analytics_events
    drop constraint analytics_page_shape,
    drop constraint analytics_public_visitor,
    drop constraint portfolio_analytics_events_event_type_check,
    drop constraint portfolio_analytics_events_page_key_check,
    add column source_key text check (source_key ~ '^[0-9a-f]{64}$'),
    add column country_code text check (country_code in ('LOCALHOST', 'UNKNOWN') or country_code ~ '^[A-Z]{2}$'),
    add column environment text check (environment in ('development', 'production')),
    drop column visitor_id,
    drop column session_id;

alter table public.portfolio_analytics_events
    add constraint portfolio_analytics_events_event_type_check
        check (event_type in ('page_request', 'chat_request', 'embedding_request', 'rate_limit')),
    add constraint portfolio_analytics_events_page_key_check
        check (page_key in ('home', 'experience', 'projects', 'education', 'skills', 'contact', 'privacy', 'other')),
    add constraint analytics_page_request_shape check (
        (event_type = 'page_request' and source = 'public' and page_key is not null and provider is null
            and model is null and outcome is null and input_tokens is null and output_tokens is null)
        or (event_type <> 'page_request' and page_key is null)
    );

create index portfolio_analytics_events_source_time_idx
    on public.portfolio_analytics_events (source_key, occurred_at desc)
    where source_key is not null;
create index portfolio_analytics_events_country_time_idx
    on public.portfolio_analytics_events (country_code, occurred_at desc)
    where country_code is not null;

create function public.read_portfolio_analytics(
    p_from timestamptz,
    p_to timestamptz,
    p_page text default null,
    p_activity text default null,
    p_limit integer default 25,
    p_offset integer default 0,
    p_granularity text default 'day',
    p_country text default null
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare result jsonb;
begin
    if p_from is null or p_to is null or p_from >= p_to
       or p_to - p_from > interval '91 days'
       or (p_page is not null and p_page not in ('home', 'experience', 'projects', 'education', 'skills', 'contact', 'privacy', 'other'))
       or (p_activity is not null and p_activity not in ('page_request', 'chat_request', 'embedding_request', 'rate_limit'))
       or (p_country is not null and p_country not in ('LOCALHOST', 'UNKNOWN') and p_country !~ '^[A-Z]{2}$')
       or p_limit is null or p_limit not between 1 and 100
       or p_offset is null or p_offset not between 0 and 50000
       or p_granularity is null or p_granularity not in ('day', 'month') then
        raise exception 'Invalid analytics query' using errcode = '22023';
    end if;

    with filtered as materialized (
        select event.occurred_at, event.source_key, event.country_code, event.source,
            event.event_type, event.page_key, event.provider, event.model, event.outcome,
            event.input_tokens, event.output_tokens, event.estimated_cost_usd
        from public.portfolio_analytics_events as event
        where event.occurred_at >= p_from and event.occurred_at < p_to
          and (p_page is null or (event.event_type = 'page_request' and event.page_key = p_page))
          and (p_activity is null or event.event_type = p_activity)
          and (p_country is null or event.country_code = p_country)
    ),
    summary as (
        select
            count(*) filter (where event_type = 'page_request') as page_requests,
            count(distinct source_key) filter (where source = 'public' and source_key is not null) as unique_sources,
            count(*) filter (where event_type = 'chat_request') as chat_requests,
            count(*) filter (where event_type = 'embedding_request') as embedding_requests,
            count(*) filter (where event_type = 'rate_limit') as rate_limited_requests,
            case when count(input_tokens) = 0 then null else sum(input_tokens) end as input_tokens,
            case when count(output_tokens) = 0 then null else sum(output_tokens) end as output_tokens,
            count(*) filter (where event_type in ('chat_request', 'embedding_request') and estimated_cost_usd is not null) as priced_requests,
            count(*) filter (where event_type in ('chat_request', 'embedding_request') and estimated_cost_usd is null) as unknown_cost_requests,
            case when count(estimated_cost_usd) filter (where event_type in ('chat_request', 'embedding_request')) = 0
                then null else sum(estimated_cost_usd) filter (where event_type in ('chat_request', 'embedding_request')) end as estimated_cost_usd
        from filtered
    ),
    buckets as (
        select generate_series(
            date_trunc(p_granularity, p_from at time zone 'UTC'),
            date_trunc(p_granularity, (p_to - interval '1 microsecond') at time zone 'UTC'),
            case when p_granularity = 'day' then interval '1 day' else interval '1 month' end
        ) as bucket
    ),
    trend_values as (
        select date_trunc(p_granularity, event.occurred_at at time zone 'UTC') as bucket,
            count(*) filter (where event.event_type = 'page_request') as page_requests,
            count(*) filter (where event.event_type = 'chat_request') as chat_requests,
            count(*) filter (where event.event_type = 'embedding_request') as embedding_requests,
            count(*) filter (where event.event_type = 'rate_limit') as rate_limited_requests
        from filtered as event group by 1
    ),
    trends as (
        select coalesce(jsonb_agg(jsonb_build_object(
            'period', to_char(buckets.bucket, case when p_granularity = 'day' then 'YYYY-MM-DD' else 'YYYY-MM' end),
            'pageRequests', coalesce(trend_values.page_requests, 0),
            'chatRequests', coalesce(trend_values.chat_requests, 0),
            'embeddingRequests', coalesce(trend_values.embedding_requests, 0),
            'rateLimitedRequests', coalesce(trend_values.rate_limited_requests, 0)
        ) order by buckets.bucket), '[]'::jsonb) as items
        from buckets left join trend_values using (bucket)
    ),
    provider_values as (
        select coalesce(provider, 'unknown') as provider, coalesce(model, 'unknown') as model,
            count(*) filter (where event_type = 'chat_request') as chat_requests,
            count(*) filter (where event_type = 'embedding_request') as embedding_requests,
            count(*) filter (where outcome = 'success') as successful_requests,
            count(*) filter (where outcome = 'failure') as failed_requests,
            count(*) filter (where outcome = 'denied') as denied_requests,
            count(*) filter (where outcome = 'cache_hit') as cache_hits,
            case when count(input_tokens) = 0 then null else sum(input_tokens) end as input_tokens,
            case when count(output_tokens) = 0 then null else sum(output_tokens) end as output_tokens,
            count(*) filter (where event_type in ('chat_request', 'embedding_request') and estimated_cost_usd is not null) as priced_requests,
            count(*) filter (where estimated_cost_usd is null and event_type in ('chat_request', 'embedding_request')) as unknown_cost_requests,
            case when count(estimated_cost_usd) filter (where event_type in ('chat_request', 'embedding_request')) = 0
                then null else sum(estimated_cost_usd) filter (where event_type in ('chat_request', 'embedding_request')) end as estimated_cost_usd
        from filtered where event_type <> 'page_request' group by 1, 2
    ),
    providers as (
        select coalesce(jsonb_agg(jsonb_build_object(
            'provider', provider, 'model', model,
            'chatRequests', chat_requests, 'embeddingRequests', embedding_requests,
            'successfulRequests', successful_requests, 'failedRequests', failed_requests,
            'deniedRequests', denied_requests, 'cacheHits', cache_hits,
            'inputTokens', input_tokens, 'outputTokens', output_tokens,
            'pricedRequests', priced_requests, 'unknownCostRequests', unknown_cost_requests,
            'estimatedCostUsd', estimated_cost_usd
        ) order by provider, model), '[]'::jsonb) as items from provider_values
    ),
    country_values as (
        select coalesce(country_code, 'UNKNOWN') as country_code,
            count(distinct source_key) filter (where source_key is not null) as sources,
            count(*) as requests,
            count(*) filter (where event_type = 'page_request') as page_requests,
            count(*) filter (where event_type = 'chat_request') as chat_requests,
            count(*) filter (where event_type = 'embedding_request') as embedding_requests
        from filtered where source = 'public'
        group by 1
    ),
    countries as (
        select coalesce(jsonb_agg(jsonb_build_object(
            'countryCode', country_code, 'sources', sources, 'requests', requests,
            'pageRequests', page_requests, 'chatRequests', chat_requests, 'embeddingRequests', embedding_requests
        ) order by requests desc, country_code), '[]'::jsonb) as items from country_values
    ),
    source_values as (
        select source_key, coalesce(country_code, 'UNKNOWN') as country_code, max(occurred_at) as last_seen,
            count(*) filter (where event_type = 'page_request') as page_requests,
            count(*) filter (where event_type = 'chat_request') as chat_requests,
            count(*) filter (where event_type = 'embedding_request') as embedding_requests,
            count(*) filter (where event_type = 'rate_limit') as rate_limited_requests,
            case when count(input_tokens) = 0 then null else sum(input_tokens) end as input_tokens,
            case when count(output_tokens) = 0 then null else sum(output_tokens) end as output_tokens,
            count(*) filter (where event_type in ('chat_request', 'embedding_request') and estimated_cost_usd is not null) as priced_requests,
            count(*) filter (where event_type in ('chat_request', 'embedding_request') and estimated_cost_usd is null) as unknown_cost_requests,
            case when count(estimated_cost_usd) filter (where event_type in ('chat_request', 'embedding_request')) = 0
                then null else sum(estimated_cost_usd) filter (where event_type in ('chat_request', 'embedding_request')) end as estimated_cost_usd
        from filtered where source_key is not null and source = 'public'
        group by source_key, coalesce(country_code, 'UNKNOWN')
    ),
    ranked_sources as (
        select row_number() over (order by last_seen desc, source_key) as position, * from source_values
    ),
    sources as (
        select count(*) as total,
            coalesce(jsonb_agg(jsonb_build_object(
                'label', 'IP-based source ' || lpad(position::text, 3, '0'),
                'countryCode', country_code, 'lastSeen', last_seen,
                'pageRequests', page_requests, 'chatRequests', chat_requests,
                'embeddingRequests', embedding_requests, 'rateLimitedRequests', rate_limited_requests,
                'inputTokens', input_tokens, 'outputTokens', output_tokens,
                'pricedRequests', priced_requests, 'unknownCostRequests', unknown_cost_requests,
                'estimatedCostUsd', estimated_cost_usd
            ) order by position) filter (where position > p_offset and position <= p_offset + p_limit), '[]'::jsonb) as items
        from ranked_sources
    )
    select jsonb_build_object(
        'timezone', 'UTC', 'granularity', p_granularity,
        'range', jsonb_build_object('from', p_from, 'toExclusive', p_to),
        'summary', jsonb_build_object(
            'pageRequests', summary.page_requests, 'uniqueSources', summary.unique_sources,
            'chatRequests', summary.chat_requests, 'embeddingRequests', summary.embedding_requests,
            'rateLimitedRequests', summary.rate_limited_requests, 'inputTokens', summary.input_tokens,
            'outputTokens', summary.output_tokens, 'pricedRequests', summary.priced_requests,
            'unknownCostRequests', summary.unknown_cost_requests, 'estimatedCostUsd', summary.estimated_cost_usd
        ),
        'trends', trends.items, 'providers', providers.items,
        'countries', countries.items,
        'sources', jsonb_build_object('total', sources.total, 'limit', p_limit, 'offset', p_offset, 'items', sources.items)
    ) into result
    from summary cross join trends cross join providers cross join countries cross join sources;

    return result;
end;
$$;

revoke all on function public.read_portfolio_analytics(timestamptz, timestamptz, text, text, integer, integer, text, text)
    from public, anon, authenticated, service_role;
grant execute on function public.read_portfolio_analytics(timestamptz, timestamptz, text, text, integer, integer, text, text)
    to service_role;

notify pgrst, 'reload schema';
