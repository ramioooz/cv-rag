\set ON_ERROR_STOP on
begin;
do $$
declare old_id bigint; fresh_id bigint; removed bigint;
begin
    if has_table_privilege('anon', 'public.portfolio_analytics_events', 'SELECT')
       or has_table_privilege('authenticated', 'public.portfolio_analytics_events', 'SELECT')
       or not has_table_privilege('service_role', 'public.portfolio_analytics_events', 'SELECT')
       or has_function_privilege('anon', 'public.prune_portfolio_analytics(integer)', 'EXECUTE') then
        raise exception 'Analytics access must be service-role-only';
    end if;

    insert into public.portfolio_analytics_events
        (occurred_at, source, event_type, page_key, source_key, country_code, environment)
    values (statement_timestamp() - interval '91 days', 'public', 'page_request', 'home', repeat('a', 64), 'LOCALHOST', 'development')
    returning id into old_id;
    insert into public.portfolio_analytics_events
        (source, event_type, page_key, source_key, country_code, environment)
    values ('public', 'page_request', 'contact', repeat('b', 64), 'AE', 'production')
    returning id into fresh_id;

    removed := public.prune_portfolio_analytics(90);
    if removed <> 1 or exists (select 1 from public.portfolio_analytics_events where id = old_id)
       or not exists (select 1 from public.portfolio_analytics_events where id = fresh_id) then
        raise exception 'Analytics retention deleted the wrong rows';
    end if;

    begin
        insert into public.portfolio_analytics_events (source, event_type)
        values ('public', 'page_request');
        raise exception 'Page request without a page key was accepted';
    exception when check_violation then null;
    end;
    insert into public.portfolio_analytics_events
        (source, event_type, provider, model, outcome, input_tokens, output_tokens, price_version, estimated_cost_usd)
    values ('public', 'chat_request', 'google', 'gemini-3.1-flash-lite', 'success', 100, 20, '2026-12-05', 0.00005500);
    begin
        insert into public.portfolio_analytics_events
            (source, event_type, outcome, estimated_cost_usd)
        values ('public', 'chat_request', 'success', 0.01);
        raise exception 'A cost without a price version was accepted';
    exception when check_violation then null;
    end;
    begin
        perform public.prune_portfolio_analytics(0);
        raise exception 'Invalid retention was accepted';
    exception when invalid_parameter_value then null;
    end;
end;
$$;
rollback;
