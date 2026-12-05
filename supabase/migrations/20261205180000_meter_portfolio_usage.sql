alter table public.portfolio_analytics_events
    drop constraint analytics_public_visitor;

alter table public.portfolio_analytics_events
    add constraint analytics_public_visitor check (
        source <> 'public' or event_type <> 'page_view' or visitor_id is not null
    );

alter table public.portfolio_analytics_events
    add column price_version text check (length(price_version) between 1 and 32),
    add column estimated_cost_usd numeric(14, 8) check (estimated_cost_usd >= 0),
    add constraint analytics_cost_has_price check (
        estimated_cost_usd is null or price_version is not null
    );
