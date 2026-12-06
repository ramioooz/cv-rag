create index portfolio_analytics_events_page_time_idx
    on public.portfolio_analytics_events (page_key, occurred_at desc)
    where event_type = 'page_view';

create function public.read_portfolio_analytics(
    p_from timestamptz,
    p_to timestamptz,
    p_page text default null,
    p_activity text default null,
    p_limit integer default 25,
    p_offset integer default 0,
    p_granularity text default 'day'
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
       or (p_page is not null and p_page not in ('home', 'experience', 'projects', 'education', 'skills', 'contact', 'other'))
       or (p_activity is not null and p_activity not in ('page_view', 'chat_request', 'embedding_request', 'rate_limit'))
       or p_limit is null or p_limit not between 1 and 100
       or p_offset is null or p_offset not between 0 and 50000
       or p_granularity is null or p_granularity not in ('day', 'month') then
        raise exception 'Invalid analytics query' using errcode = '22023';
    end if;

    with filtered as materialized (
        select event.occurred_at, event.visitor_id, event.session_id, event.source,
            event.event_type, event.page_key, event.provider, event.model, event.outcome,
            event.input_tokens, event.output_tokens, event.estimated_cost_usd
        from public.portfolio_analytics_events as event
        where event.occurred_at >= p_from and event.occurred_at < p_to
          and (p_page is null or (event.event_type = 'page_view' and event.page_key = p_page))
          and (p_activity is null or event.event_type = p_activity)
    ),
    summary as (
        select
            count(*) filter (where event_type = 'page_view') as page_views,
            count(distinct visitor_id) filter (where source = 'public' and visitor_id is not null) as unique_visitors,
            count(distinct session_id) filter (where event_type = 'page_view' and session_id is not null) as sessions,
            count(*) filter (where event_type = 'chat_request') as chat_requests,
            count(*) filter (where event_type = 'embedding_request') as embedding_requests,
            count(*) filter (where event_type = 'rate_limit') as rate_limited_requests,
            count(*) filter (where event_type <> 'page_view' and visitor_id is null) as unattributed_requests,
            case when count(input_tokens) = 0 then null else sum(input_tokens) end as input_tokens,
            case when count(output_tokens) = 0 then null else sum(output_tokens) end as output_tokens,
            count(*) filter (where event_type in ('chat_request', 'embedding_request') and estimated_cost_usd is not null) as priced_requests,
            count(*) filter (where event_type in ('chat_request', 'embedding_request') and estimated_cost_usd is null) as unknown_cost_requests,
            case when count(estimated_cost_usd) filter (where event_type in ('chat_request', 'embedding_request')) = 0
                then null
                else sum(estimated_cost_usd) filter (where event_type in ('chat_request', 'embedding_request'))
            end as estimated_cost_usd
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
            count(*) filter (where event.event_type = 'page_view') as page_views,
            count(*) filter (where event.event_type = 'chat_request') as chat_requests,
            count(*) filter (where event.event_type = 'embedding_request') as embedding_requests,
            count(*) filter (where event.event_type = 'rate_limit') as rate_limited_requests
        from filtered as event
        group by 1
    ),
    trends as (
        select coalesce(jsonb_agg(jsonb_build_object(
            'period', to_char(buckets.bucket, case when p_granularity = 'day' then 'YYYY-MM-DD' else 'YYYY-MM' end),
            'pageViews', coalesce(trend_values.page_views, 0),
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
                then null
                else sum(estimated_cost_usd) filter (where event_type in ('chat_request', 'embedding_request'))
            end as estimated_cost_usd
        from filtered
        where event_type <> 'page_view'
        group by 1, 2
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
        ) order by provider, model), '[]'::jsonb) as items
        from provider_values
    ),
    visitor_values as (
        select visitor_id, max(occurred_at) as last_seen,
            count(*) as event_count,
            count(*) filter (where event_type = 'page_view') as page_views,
            count(distinct session_id) filter (where event_type = 'page_view' and session_id is not null) as sessions,
            count(*) filter (where event_type = 'chat_request') as chat_requests,
            count(*) filter (where event_type = 'embedding_request') as embedding_requests,
            count(*) filter (where event_type = 'rate_limit') as rate_limited_requests,
            case when count(input_tokens) = 0 then null else sum(input_tokens) end as input_tokens,
            case when count(output_tokens) = 0 then null else sum(output_tokens) end as output_tokens,
            count(*) filter (where event_type in ('chat_request', 'embedding_request') and estimated_cost_usd is not null) as priced_requests,
            count(*) filter (where event_type in ('chat_request', 'embedding_request') and estimated_cost_usd is null) as unknown_cost_requests,
            case when count(estimated_cost_usd) filter (where event_type in ('chat_request', 'embedding_request')) = 0
                then null
                else sum(estimated_cost_usd) filter (where event_type in ('chat_request', 'embedding_request'))
            end as estimated_cost_usd
        from filtered
        where visitor_id is not null and source = 'public'
        group by visitor_id
    ),
    ranked_visitors as (
        select row_number() over (order by last_seen desc, visitor_id) as position, *
        from visitor_values
    ),
    visitors as (
        select count(*) as total,
            coalesce(jsonb_agg(jsonb_build_object(
                'label', 'Visitor ' || position,
                'lastSeen', last_seen,
                'events', event_count,
                'pageViews', page_views,
                'sessions', sessions,
                'chatRequests', chat_requests,
                'embeddingRequests', embedding_requests,
                'rateLimitedRequests', rate_limited_requests,
                'inputTokens', input_tokens,
                'outputTokens', output_tokens,
                'pricedRequests', priced_requests,
                'unknownCostRequests', unknown_cost_requests,
                'estimatedCostUsd', estimated_cost_usd
            ) order by position) filter (where position > p_offset and position <= p_offset + p_limit), '[]'::jsonb) as items
        from ranked_visitors
    )
    select jsonb_build_object(
        'timezone', 'UTC',
        'granularity', p_granularity,
        'range', jsonb_build_object('from', p_from, 'toExclusive', p_to),
        'summary', jsonb_build_object(
            'pageViews', summary.page_views,
            'uniqueVisitors', summary.unique_visitors,
            'sessions', summary.sessions,
            'chatRequests', summary.chat_requests,
            'embeddingRequests', summary.embedding_requests,
            'rateLimitedRequests', summary.rate_limited_requests,
            'unattributedRequests', summary.unattributed_requests,
            'inputTokens', summary.input_tokens,
            'outputTokens', summary.output_tokens,
            'pricedRequests', summary.priced_requests,
            'unknownCostRequests', summary.unknown_cost_requests,
            'estimatedCostUsd', summary.estimated_cost_usd
        ),
        'trends', trends.items,
        'providers', providers.items,
        'visitors', jsonb_build_object('total', visitors.total, 'limit', p_limit, 'offset', p_offset, 'items', visitors.items)
    ) into result
    from summary cross join trends cross join providers cross join visitors;

    return result;
end;
$$;

revoke all on function public.read_portfolio_analytics(timestamptz, timestamptz, text, text, integer, integer, text)
    from public, anon, authenticated, service_role;
grant execute on function public.read_portfolio_analytics(timestamptz, timestamptz, text, text, integer, integer, text)
    to service_role;
