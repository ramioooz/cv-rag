alter table public.ai_embedding_configurations
  drop constraint if exists ai_embedding_configurations_provider_check,
  drop constraint if exists ai_embedding_configurations_model_check,
  drop constraint if exists ai_embedding_configurations_dimensions_check,
  drop constraint if exists ai_embedding_configurations_check;
alter table public.ai_embedding_configurations
  add constraint ai_embedding_configurations_provider_check check (provider in ('google','openai','voyage')),
  add constraint ai_embedding_configurations_model_check check (model in (
    'gemini-embedding-001','text-embedding-3-small','text-embedding-3-large','voyage-4-lite')),
  add constraint ai_embedding_configurations_dimensions_check check (dimensions in (768,1024,1536)),
  add constraint ai_embedding_configurations_check check (
    (provider='google' and model='gemini-embedding-001' and dimensions in (768,1536))
    or (provider='openai' and model in ('text-embedding-3-small','text-embedding-3-large') and dimensions in (768,1536))
    or (provider='voyage' and model='voyage-4-lite' and dimensions=1024));

insert into public.ai_embedding_configurations(provider,model,dimensions)
values ('voyage','voyage-4-lite',1024)
on conflict(provider,model,dimensions) do nothing;

alter table public.ai_embedding_secret_refs drop constraint if exists ai_embedding_secret_refs_provider_check;
alter table public.ai_embedding_secret_refs
  add constraint ai_embedding_secret_refs_provider_check check(provider in ('google','openai','voyage'));

alter table public.provider_usage_windows drop constraint if exists provider_usage_windows_provider_check;
alter table public.provider_usage_windows
  add constraint provider_usage_windows_provider_check check(provider in ('google','openai','anthropic','voyage'));
alter table public.provider_cooldowns drop constraint if exists provider_cooldowns_provider_check;
alter table public.provider_cooldowns
  add constraint provider_cooldowns_provider_check check(provider in ('google','openai','anthropic','voyage'));
alter table public.provider_budget_settings drop constraint if exists provider_budget_settings_provider_check;
alter table public.provider_budget_settings
  add constraint provider_budget_settings_provider_check check(provider in ('google','openai','anthropic','voyage'));
insert into public.provider_budget_settings(provider,model,requests_per_minute,requests_per_day)
select 'voyage','voyage-4-lite',budget.requests_per_minute,budget.requests_per_day
from public.ai_embedding_settings settings
join public.ai_embedding_configurations configuration on configuration.id=settings.active_configuration_id
join public.provider_budget_settings budget on budget.provider=configuration.provider and budget.model=configuration.model
where settings.singleton
on conflict(provider,model) do nothing;

create or replace function public.read_ai_embedding_provider_settings()
returns jsonb language sql stable security definer set search_path='' as $$
    select jsonb_build_object('embedding',public.read_ai_embedding_settings(), 'configuredProviders',jsonb_build_object(
      'google',exists(select 1 from public.ai_embedding_secret_refs where provider='google'),
      'openai',exists(select 1 from public.ai_embedding_secret_refs where provider='openai'),
      'voyage',exists(select 1 from public.ai_embedding_secret_refs where provider='voyage')));
$$;

create or replace function public.read_ai_embedding_provider_secret(p_provider text)
returns text language plpgsql stable security definer set search_path='' as $$
declare result text;
begin
    if p_provider not in ('google','openai','voyage') then return null; end if;
    select d.decrypted_secret into result from public.ai_embedding_secret_refs r
      join vault.decrypted_secrets d on d.id=r.secret_id where r.provider=p_provider;
    return result;
end;
$$;

create or replace function public.save_ai_embedding_provider_secret(p_provider text,p_api_key text)
returns boolean language plpgsql volatile security definer set search_path='' as $$
declare secret_ref uuid;
begin
    if p_provider not in ('google','openai','voyage') or p_api_key is null
      or length(btrim(p_api_key)) not between 16 and 4096 or p_api_key ~ '[\r\n]' then return false; end if;
    perform pg_advisory_xact_lock(hashtextextended('embedding-secret:'||p_provider,0));
    select secret_id into secret_ref from public.ai_embedding_secret_refs where provider=p_provider for update;
    if secret_ref is null then
      secret_ref:=vault.create_secret(btrim(p_api_key),'portfolio-embedding-'||p_provider,'Server-side résumé embedding API key');
      insert into public.ai_embedding_secret_refs(provider,secret_id) values(p_provider,secret_ref)
      on conflict(provider) do update set secret_id=excluded.secret_id,updated_at=now();
    else
      perform vault.update_secret(secret_ref,btrim(p_api_key),'portfolio-embedding-'||p_provider,'Server-side résumé embedding API key');
      update public.ai_embedding_secret_refs set updated_at=now() where provider=p_provider;
    end if;
    return true;
end;
$$;

create or replace function public.admit_provider_request(p_provider text,p_model text,p_minute_limit integer,p_day_limit integer)
returns jsonb language plpgsql volatile security invoker set search_path = '' as $$
declare current_timepoint timestamptz; minute_start timestamptz; day_start timestamptz;
    next_day timestamptz; blocked timestamptz; minute_count integer; day_count integer;
    effective_minute_limit integer; effective_day_limit integer;
begin
    if p_provider not in ('google','openai','anthropic','voyage') or p_model is null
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

create or replace function public.set_provider_cooldown(p_provider text,p_model text,p_seconds integer)
returns boolean language plpgsql volatile security invoker set search_path = '' as $$
begin
    if p_provider not in ('google','openai','anthropic','voyage') or p_model is null or length(p_model) not between 1 and 128
       or p_seconds is null or p_seconds not between 1 and 90000 then return false; end if;
    perform pg_advisory_xact_lock(hashtextextended('provider-budget:'||p_provider||':'||p_model,0));
    insert into public.provider_cooldowns(provider,model,blocked_until)
      values(p_provider,p_model,clock_timestamp()+make_interval(secs=>p_seconds))
      on conflict(provider,model) do update set blocked_until=greatest(provider_cooldowns.blocked_until,excluded.blocked_until);
    return true;
end;
$$;

create or replace function public.record_provider_usage(p_provider text,p_model text,p_input_tokens bigint,p_output_tokens bigint)
returns boolean language plpgsql volatile security invoker set search_path = '' as $$
declare stamp timestamptz:=clock_timestamp();
begin
    if p_provider not in ('google','openai','anthropic','voyage') or p_model is null or length(p_model) not between 1 and 128
       or p_input_tokens is null or p_output_tokens is null or p_input_tokens<0 or p_output_tokens<0
       or p_input_tokens>100000000 or p_output_tokens>100000000 then return false; end if;
    update public.provider_usage_windows set input_tokens=input_tokens+p_input_tokens,output_tokens=output_tokens+p_output_tokens
      where provider=p_provider and model=p_model and ((window_kind='minute' and window_start=date_trunc('minute',stamp))
      or (window_kind='day' and window_start=date_trunc('day',stamp at time zone 'America/Los_Angeles') at time zone 'America/Los_Angeles'));
    return found;
end;
$$;

create or replace function public.delete_saved_ai_provider_keys()
returns boolean language plpgsql volatile security definer set search_path = '' as $$
declare lock_key text; secret_ref uuid;
begin
    for lock_key in
      select key_name from (values ('provider-secret:google'),('provider-secret:openai'),('provider-secret:anthropic'),
        ('embedding-secret:google'),('embedding-secret:openai'),('embedding-secret:voyage')) as keys(key_name) order by key_name
    loop
      perform pg_advisory_xact_lock(hashtextextended(lock_key,0));
    end loop;
    for secret_ref in
      select secret_id from public.ai_provider_secret_refs
      union select secret_id from public.ai_embedding_secret_refs
    loop
      delete from vault.secrets where id=secret_ref;
    end loop;
    delete from public.ai_provider_secret_refs where provider in ('google','openai','anthropic');
    delete from public.ai_embedding_secret_refs where provider in ('google','openai','voyage');
    delete from public.admin_provider_test_readiness where test_kind in ('chat','embedding');
    return true;
end;
$$;

revoke all on function public.delete_saved_ai_provider_keys() from public,anon,authenticated,service_role;
grant execute on function public.delete_saved_ai_provider_keys() to service_role;
