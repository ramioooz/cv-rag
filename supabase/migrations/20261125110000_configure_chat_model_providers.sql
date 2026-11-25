create extension if not exists supabase_vault with schema vault;

create table public.ai_provider_settings (
    singleton boolean primary key default true check (singleton),
    chat_provider text not null check (chat_provider in ('google','openai','anthropic')),
    chat_model text not null check (chat_model ~ '^[a-zA-Z0-9][a-zA-Z0-9._/-]{0,127}$'),
    updated_at timestamptz not null default now()
);
insert into public.ai_provider_settings(singleton,chat_provider,chat_model)
values(true,'google','gemini-3.1-flash-lite');
alter table public.ai_provider_settings enable row level security;
revoke all on public.ai_provider_settings from public,anon,authenticated,service_role;

create table public.ai_provider_secret_refs (
    provider text primary key check (provider in ('google','openai','anthropic')),
    secret_id uuid not null unique,
    updated_at timestamptz not null default now()
);
alter table public.ai_provider_secret_refs enable row level security;
revoke all on public.ai_provider_secret_refs from public,anon,authenticated,service_role;

alter table public.provider_usage_windows add column provider text not null default 'google'
    check (provider in ('google','openai','anthropic'));
alter table public.provider_usage_windows drop constraint provider_usage_windows_pkey;
alter table public.provider_usage_windows add primary key (provider,model,window_kind,window_start);
alter table public.provider_cooldowns add column provider text not null default 'google'
    check (provider in ('google','openai','anthropic'));
alter table public.provider_cooldowns drop constraint provider_cooldowns_pkey;
alter table public.provider_cooldowns add primary key (provider,model);
alter table public.provider_budget_settings add column provider text not null default 'google'
    check (provider in ('google','openai','anthropic'));
alter table public.provider_budget_settings drop constraint provider_budget_settings_pkey;
alter table public.provider_budget_settings add primary key (provider,model);

create or replace function public.read_ai_provider_settings()
returns jsonb language sql stable security definer set search_path = '' as $$
    select jsonb_build_object(
        'chatProvider',s.chat_provider,
        'chatModel',s.chat_model,
        'configuredProviders',jsonb_build_object(
            'google',exists(select 1 from public.ai_provider_secret_refs r where r.provider='google'),
            'openai',exists(select 1 from public.ai_provider_secret_refs r where r.provider='openai'),
            'anthropic',exists(select 1 from public.ai_provider_secret_refs r where r.provider='anthropic')
        )
    )
    from public.ai_provider_settings s where s.singleton=true;
$$;

create or replace function public.read_ai_provider_secret(p_provider text)
returns text language plpgsql stable security definer set search_path = '' as $$
declare result text;
begin
    if p_provider not in ('google','openai','anthropic') then return null; end if;
    select d.decrypted_secret into result
    from public.ai_provider_secret_refs r
    join vault.decrypted_secrets d on d.id=r.secret_id
    where r.provider=p_provider;
    return result;
end;
$$;

create or replace function public.save_ai_provider_secret(p_provider text,p_api_key text)
returns boolean language plpgsql volatile security definer set search_path = '' as $$
declare secret_ref uuid;
begin
    if p_provider not in ('google','openai','anthropic') or p_api_key is null
       or length(btrim(p_api_key)) not between 16 and 4096 or p_api_key ~ '[\r\n]' then return false; end if;
    perform pg_advisory_xact_lock(hashtextextended('provider-secret:'||p_provider,0));
    select r.secret_id into secret_ref from public.ai_provider_secret_refs r where r.provider=p_provider for update;
    if secret_ref is null then
        secret_ref := vault.create_secret(btrim(p_api_key),'portfolio-provider-'||p_provider,
            'Server-side provider API key for the portfolio application');
        insert into public.ai_provider_secret_refs(provider,secret_id)
        values(p_provider,secret_ref)
        on conflict(provider) do update set secret_id=excluded.secret_id,updated_at=now();
    else
        perform vault.update_secret(secret_ref,btrim(p_api_key),'portfolio-provider-'||p_provider,
            'Server-side provider API key for the portfolio application');
        update public.ai_provider_secret_refs set updated_at=now() where provider=p_provider;
    end if;
    return true;
end;
$$;

create or replace function public.save_ai_provider_settings(p_chat_provider text,p_chat_model text,p_api_key text default null)
returns boolean language plpgsql volatile security definer set search_path = '' as $$
declare secret_ref uuid;
begin
    if p_chat_provider not in ('google','openai','anthropic')
       or p_chat_model is null or p_chat_model !~ '^[a-zA-Z0-9][a-zA-Z0-9._/-]{0,127}$'
       or (p_chat_provider='google' and p_chat_model not in ('gemini-3.1-flash-lite'))
       or (p_chat_provider='openai' and p_chat_model not in ('gpt-6-luna'))
       or (p_chat_provider='anthropic' and p_chat_model not in ('claude-haiku-5-5'))
       or (p_api_key is not null and (length(btrim(p_api_key)) not between 16 and 4096 or p_api_key ~ '[\r\n]')) then
        return false;
    end if;
    if p_api_key is not null then
        perform pg_advisory_xact_lock(hashtextextended('provider-secret:'||p_chat_provider,0));
        select r.secret_id into secret_ref from public.ai_provider_secret_refs r where r.provider=p_chat_provider for update;
        if secret_ref is null then
            secret_ref := vault.create_secret(btrim(p_api_key),'portfolio-provider-'||p_chat_provider,
                'Server-side provider API key for the portfolio application');
            insert into public.ai_provider_secret_refs(provider,secret_id)
            values(p_chat_provider,secret_ref)
            on conflict(provider) do update set secret_id=excluded.secret_id,updated_at=now();
        else
            perform vault.update_secret(secret_ref,btrim(p_api_key),'portfolio-provider-'||p_chat_provider,
                'Server-side provider API key for the portfolio application');
            update public.ai_provider_secret_refs set updated_at=now() where provider=p_chat_provider;
        end if;
    end if;
    insert into public.ai_provider_settings(singleton,chat_provider,chat_model,updated_at)
    values(true,p_chat_provider,p_chat_model,now())
    on conflict(singleton) do update set chat_provider=excluded.chat_provider,chat_model=excluded.chat_model,updated_at=now();
    return true;
end;
$$;

create or replace function public.admit_provider_request(p_provider text,p_model text,p_minute_limit integer,p_day_limit integer)
returns jsonb language plpgsql volatile security invoker set search_path = '' as $$
declare current_timepoint timestamptz; minute_start timestamptz; day_start timestamptz;
    next_day timestamptz; blocked timestamptz; minute_count integer; day_count integer;
    effective_minute_limit integer; effective_day_limit integer;
begin
    if p_provider not in ('google','openai','anthropic') or p_model is null
       or p_model !~ '^[a-zA-Z0-9][a-zA-Z0-9._/-]{0,127}$'
       or p_minute_limit is not null and p_minute_limit not between 1 and 1000000
       or p_day_limit is not null and p_day_limit not between 1 and 10000000 then
        raise exception 'Invalid provider budget' using errcode = '22023';
    end if;
    perform pg_advisory_xact_lock(hashtextextended('provider-budget:'||p_provider||':'||p_model,0));
    select requests_per_minute,requests_per_day into effective_minute_limit,effective_day_limit
    from public.provider_budget_settings where provider=p_provider and model=p_model;
    if not found then effective_minute_limit:=p_minute_limit; effective_day_limit:=p_day_limit; end if;
    if effective_minute_limit is null or effective_minute_limit not between 1 and 1000000
       or effective_day_limit is null or effective_day_limit not between 1 and 10000000 then
        raise exception 'Configure valid provider request budgets' using errcode = '22023';
    end if;
    current_timepoint:=clock_timestamp();
    minute_start:=date_trunc('minute',current_timepoint);
    day_start:=date_trunc('day',current_timepoint at time zone 'America/Los_Angeles') at time zone 'America/Los_Angeles';
    next_day:=(date_trunc('day',current_timepoint at time zone 'America/Los_Angeles')+interval '1 day') at time zone 'America/Los_Angeles';
    select blocked_until into blocked from public.provider_cooldowns where provider=p_provider and model=p_model;
    if blocked>current_timepoint then
        return jsonb_build_object('allowed',false,'retryAfter',greatest(1,ceil(extract(epoch from blocked-current_timepoint))::integer));
    end if;
    select requests into minute_count from public.provider_usage_windows
    where provider=p_provider and model=p_model and window_kind='minute' and window_start=minute_start;
    select requests into day_count from public.provider_usage_windows
    where provider=p_provider and model=p_model and window_kind='day' and window_start=day_start;
    if coalesce(day_count,0)>=effective_day_limit then
        return jsonb_build_object('allowed',false,'retryAfter',greatest(1,ceil(extract(epoch from next_day-current_timepoint))::integer));
    end if;
    if coalesce(minute_count,0)>=effective_minute_limit then
        return jsonb_build_object('allowed',false,'retryAfter',greatest(1,ceil(extract(epoch from minute_start+interval '1 minute'-current_timepoint))::integer));
    end if;
    insert into public.provider_usage_windows(provider,model,window_kind,window_start,requests)
    values(p_provider,p_model,'minute',minute_start,1),(p_provider,p_model,'day',day_start,1)
    on conflict(provider,model,window_kind,window_start) do update set requests=provider_usage_windows.requests+1;
    delete from public.provider_usage_windows where provider=p_provider and window_start<current_timepoint-interval '3 days';
    return jsonb_build_object('allowed',true);
end;
$$;

create or replace function public.admit_provider_request(p_model text,p_minute_limit integer,p_day_limit integer)
returns jsonb language sql volatile security invoker set search_path = '' as $$
    select public.admit_provider_request('google',p_model,p_minute_limit,p_day_limit);
$$;

create or replace function public.set_provider_cooldown(p_provider text,p_model text,p_seconds integer)
returns boolean language plpgsql volatile security invoker set search_path = '' as $$
begin
    if p_provider not in ('google','openai','anthropic') or p_model is null or length(p_model) not between 1 and 128
       or p_seconds is null or p_seconds not between 1 and 90000 then return false; end if;
    perform pg_advisory_xact_lock(hashtextextended('provider-budget:'||p_provider||':'||p_model,0));
    insert into public.provider_cooldowns(provider,model,blocked_until)
    values(p_provider,p_model,clock_timestamp()+make_interval(secs=>p_seconds))
    on conflict(provider,model) do update set blocked_until=greatest(provider_cooldowns.blocked_until,excluded.blocked_until);
    return true;
end;
$$;
create or replace function public.set_provider_cooldown(p_model text,p_seconds integer)
returns boolean language sql volatile security invoker set search_path = '' as $$
    select public.set_provider_cooldown('google',p_model,p_seconds);
$$;

create or replace function public.record_provider_usage(p_provider text,p_model text,p_input_tokens bigint,p_output_tokens bigint)
returns boolean language plpgsql volatile security invoker set search_path = '' as $$
declare stamp timestamptz:=clock_timestamp();
begin
    if p_provider not in ('google','openai','anthropic') or p_model is null or length(p_model) not between 1 and 128
       or p_input_tokens is null or p_output_tokens is null or p_input_tokens<0 or p_output_tokens<0
       or p_input_tokens>100000000 or p_output_tokens>100000000 then return false; end if;
    update public.provider_usage_windows set input_tokens=input_tokens+p_input_tokens,output_tokens=output_tokens+p_output_tokens
    where provider=p_provider and model=p_model and ((window_kind='minute' and window_start=date_trunc('minute',stamp))
      or (window_kind='day' and window_start=date_trunc('day',stamp at time zone 'America/Los_Angeles') at time zone 'America/Los_Angeles'));
    return found;
end;
$$;
create or replace function public.record_provider_usage(p_model text,p_input_tokens bigint,p_output_tokens bigint)
returns boolean language sql volatile security invoker set search_path = '' as $$
    select public.record_provider_usage('google',p_model,p_input_tokens,p_output_tokens);
$$;

revoke all on function public.read_ai_provider_settings(),public.read_ai_provider_secret(text),public.save_ai_provider_secret(text,text),
    public.save_ai_provider_settings(text,text,text),public.admit_provider_request(text,text,integer,integer),
    public.set_provider_cooldown(text,text,integer),public.record_provider_usage(text,text,bigint,bigint)
    from public,anon,authenticated,service_role;
grant execute on function public.read_ai_provider_settings(),public.read_ai_provider_secret(text),public.save_ai_provider_secret(text,text),
    public.save_ai_provider_settings(text,text,text),public.admit_provider_request(text,text,integer,integer),
    public.set_provider_cooldown(text,text,integer),public.record_provider_usage(text,text,bigint,bigint)
    to service_role;
