create table public.provider_budget_settings (
    model text primary key check (model ~ '^[a-zA-Z0-9][a-zA-Z0-9._/-]{0,127}$'),
    requests_per_minute integer not null check (requests_per_minute between 1 and 1000000),
    requests_per_day integer not null check (requests_per_day between 1 and 10000000),
    updated_at timestamptz not null default now()
);
alter table public.provider_budget_settings enable row level security;
revoke all on public.provider_budget_settings from public,anon,authenticated,service_role;
grant select,insert,update,delete on public.provider_budget_settings to service_role;

create or replace function public.admit_provider_request(p_model text,p_minute_limit integer,p_day_limit integer)
returns jsonb language plpgsql volatile security invoker set search_path = '' as $$
declare current_timepoint timestamptz; minute_start timestamptz; day_start timestamptz;
    next_day timestamptz; blocked timestamptz; minute_count integer; day_count integer;
    effective_minute_limit integer; effective_day_limit integer;
begin
    if p_model is null or p_model !~ '^[a-zA-Z0-9][a-zA-Z0-9._/-]{0,127}$' then
        raise exception 'Invalid provider model' using errcode = '22023';
    end if;
    perform pg_advisory_xact_lock(hashtextextended('provider-budget:'||p_model,0));
    select requests_per_minute,requests_per_day into effective_minute_limit,effective_day_limit
    from public.provider_budget_settings where model=p_model;
    if not found then
        effective_minute_limit := p_minute_limit;
        effective_day_limit := p_day_limit;
    end if;
    if effective_minute_limit is null or effective_minute_limit not between 1 and 1000000
       or effective_day_limit is null or effective_day_limit not between 1 and 10000000 then
        raise exception 'Configure valid provider request budgets' using errcode = '22023';
    end if;
    current_timepoint := clock_timestamp();
    minute_start := date_trunc('minute',current_timepoint);
    day_start := date_trunc('day',current_timepoint at time zone 'America/Los_Angeles') at time zone 'America/Los_Angeles';
    next_day := (date_trunc('day',current_timepoint at time zone 'America/Los_Angeles') + interval '1 day') at time zone 'America/Los_Angeles';
    select blocked_until into blocked from public.provider_cooldowns where model=p_model;
    if blocked > current_timepoint then
        return jsonb_build_object('allowed',false,'retryAfter',greatest(1,ceil(extract(epoch from blocked-current_timepoint))::integer));
    end if;
    select requests into minute_count from public.provider_usage_windows where model=p_model and window_kind='minute' and window_start=minute_start;
    select requests into day_count from public.provider_usage_windows where model=p_model and window_kind='day' and window_start=day_start;
    if coalesce(day_count,0)>=effective_day_limit then
        return jsonb_build_object('allowed',false,'retryAfter',greatest(1,ceil(extract(epoch from next_day-current_timepoint))::integer));
    end if;
    if coalesce(minute_count,0)>=effective_minute_limit then
        return jsonb_build_object('allowed',false,'retryAfter',greatest(1,ceil(extract(epoch from minute_start+interval '1 minute'-current_timepoint))::integer));
    end if;
    insert into public.provider_usage_windows(model,window_kind,window_start,requests)
    values(p_model,'minute',minute_start,1),(p_model,'day',day_start,1)
    on conflict(model,window_kind,window_start) do update set requests=provider_usage_windows.requests+1;
    delete from public.provider_usage_windows where model=p_model and window_start<current_timepoint-interval '3 days';
    return jsonb_build_object('allowed',true);
end;
$$;
