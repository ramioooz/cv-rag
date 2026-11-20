create index resume_chunks_text_search_idx on public.resume_chunks
    using gin (to_tsvector('pg_catalog.english', content));

create function public.retrieve_hybrid_resume(
    p_query_embedding extensions.vector, p_query_text text,
    p_vector_floor double precision default 0, p_candidate_count integer default 20
) returns jsonb
language plpgsql stable security invoker set search_path = '' as $$
declare result jsonb; active_id uuid; search_query tsquery;
begin
    if p_query_embedding is null or extensions.vector_dims(p_query_embedding) <> 768
       or extensions.vector_norm(p_query_embedding) = 0
       or p_vector_floor is null or p_vector_floor not between -1 and 1
       or p_candidate_count is null or p_candidate_count not between 1 and 20
       or p_query_text is null or length(p_query_text) > 2000 then
        raise exception 'Invalid retrieval parameters' using errcode = '22023';
    end if;
    select c.ingestion_id into active_id from public.resume_chunks c
    join public.ingestion_attempts a on a.id = c.ingestion_id
    where a.status = 'published' and a.reviewed_content_hash is not null limit 1;
    search_query := websearch_to_tsquery('pg_catalog.english', p_query_text);
    with eligible as materialized (
        select c.*, 1 - (c.embedding operator(extensions.<=>) p_query_embedding) as similarity
        from public.resume_chunks c where c.ingestion_id = active_id
    ), vector_hits as (
        select e.id, row_number() over(order by e.similarity desc, e.chunk_index, e.id) as rank
        from eligible e where e.similarity between p_vector_floor and 1
        order by e.similarity desc, e.chunk_index, e.id limit p_candidate_count
    ), text_hits as (
        select e.id, row_number() over(order by ts_rank_cd(to_tsvector('pg_catalog.english', e.content), search_query) desc, e.chunk_index, e.id) as rank
        from eligible e where to_tsvector('pg_catalog.english', e.content) @@ search_query
        order by ts_rank_cd(to_tsvector('pg_catalog.english', e.content), search_query) desc, e.chunk_index, e.id
        limit p_candidate_count
    ), fused as (
        select coalesce(v.id,t.id) as id, v.rank as vector_rank, t.rank as lexical_rank,
            coalesce(1.0/(60+v.rank),0) + coalesce(1.0/(60+t.rank),0) as fusion_score
        from vector_hits v full outer join text_hits t on t.id = v.id
    ), chosen as (
        select e.id, e.ingestion_id, e.chunk_index, e.content, e.metadata,
            e.similarity, f.vector_rank, f.lexical_rank, f.fusion_score
        from fused f join eligible e on e.id = f.id
        order by f.fusion_score desc, e.chunk_index, e.id limit p_candidate_count
    ) select coalesce(jsonb_agg(to_jsonb(chosen) order by fusion_score desc, chunk_index, id),'[]'::jsonb) into result from chosen;
    return jsonb_build_object('activeResumeId',active_id,'chunks',result);
end;
$$;

create table public.provider_usage_windows (
    model text not null, window_kind text not null check (window_kind in ('minute','day')),
    window_start timestamptz not null, requests integer not null default 0 check (requests >= 0),
    input_tokens bigint not null default 0 check (input_tokens >= 0),
    output_tokens bigint not null default 0 check (output_tokens >= 0),
    primary key (model,window_kind,window_start)
);
create table public.provider_cooldowns (
    model text primary key, blocked_until timestamptz not null
);
alter table public.provider_usage_windows enable row level security;
alter table public.provider_cooldowns enable row level security;
revoke all on public.provider_usage_windows,public.provider_cooldowns from public,anon,authenticated,service_role;
grant select,insert,update,delete on public.provider_usage_windows,public.provider_cooldowns to service_role;

create function public.admit_provider_request(p_model text,p_minute_limit integer,p_day_limit integer)
returns jsonb language plpgsql volatile security invoker set search_path = '' as $$
declare current_timepoint timestamptz; minute_start timestamptz; day_start timestamptz;
    next_day timestamptz; blocked timestamptz; minute_count integer; day_count integer;
begin
    if p_model is null or p_model !~ '^[a-zA-Z0-9][a-zA-Z0-9._/-]{0,127}$'
       or p_minute_limit is null or p_minute_limit not between 1 and 1000000
       or p_day_limit is null or p_day_limit not between 1 and 10000000 then
        raise exception 'Invalid provider budget' using errcode = '22023';
    end if;
    perform pg_advisory_xact_lock(hashtextextended('provider-budget:'||p_model,0));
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
    if coalesce(day_count,0)>=p_day_limit then
        return jsonb_build_object('allowed',false,'retryAfter',greatest(1,ceil(extract(epoch from next_day-current_timepoint))::integer));
    end if;
    if coalesce(minute_count,0)>=p_minute_limit then
        return jsonb_build_object('allowed',false,'retryAfter',greatest(1,ceil(extract(epoch from minute_start+interval '1 minute'-current_timepoint))::integer));
    end if;
    insert into public.provider_usage_windows(model,window_kind,window_start,requests)
    values(p_model,'minute',minute_start,1),(p_model,'day',day_start,1)
    on conflict(model,window_kind,window_start) do update set requests=provider_usage_windows.requests+1;
    delete from public.provider_usage_windows where model=p_model and window_start<current_timepoint-interval '3 days';
    return jsonb_build_object('allowed',true);
end;
$$;

create function public.set_provider_cooldown(p_model text,p_seconds integer)
returns boolean language plpgsql volatile security invoker set search_path = '' as $$
begin
    if p_model is null or length(p_model) not between 1 and 128 or p_seconds is null or p_seconds not between 1 and 90000 then return false; end if;
    perform pg_advisory_xact_lock(hashtextextended('provider-budget:'||p_model,0));
    insert into public.provider_cooldowns(model,blocked_until) values(p_model,clock_timestamp()+make_interval(secs=>p_seconds))
    on conflict(model) do update set blocked_until=greatest(provider_cooldowns.blocked_until,excluded.blocked_until);
    return true;
end;
$$;

create function public.record_provider_usage(p_model text,p_input_tokens bigint,p_output_tokens bigint)
returns boolean language plpgsql volatile security invoker set search_path = '' as $$
declare stamp timestamptz := clock_timestamp();
begin
    if p_model is null or length(p_model) not between 1 and 128 or p_input_tokens is null or p_output_tokens is null
       or p_input_tokens<0 or p_output_tokens<0 or p_input_tokens>100000000 or p_output_tokens>100000000 then return false; end if;
    update public.provider_usage_windows set input_tokens=input_tokens+p_input_tokens,output_tokens=output_tokens+p_output_tokens
    where model=p_model and ((window_kind='minute' and window_start=date_trunc('minute',stamp))
      or (window_kind='day' and window_start=date_trunc('day',stamp at time zone 'America/Los_Angeles') at time zone 'America/Los_Angeles'));
    return found;
end;
$$;
revoke all on function public.retrieve_hybrid_resume(extensions.vector,text,double precision,integer),
    public.admit_provider_request(text,integer,integer),public.set_provider_cooldown(text,integer),public.record_provider_usage(text,bigint,bigint)
    from public,anon,authenticated,service_role;
grant execute on function public.retrieve_hybrid_resume(extensions.vector,text,double precision,integer),
    public.admit_provider_request(text,integer,integer),public.set_provider_cooldown(text,integer),public.record_provider_usage(text,bigint,bigint)
    to service_role;
