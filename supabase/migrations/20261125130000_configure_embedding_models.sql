create table public.ai_embedding_configurations (
    id uuid primary key default gen_random_uuid(),
    provider text not null check (provider in ('google','openai')),
    model text not null check (model in ('gemini-embedding-001','text-embedding-3-small','text-embedding-3-large')),
    dimensions integer not null check (dimensions in (768,1536)),
    created_at timestamptz not null default now(),
    unique(provider,model,dimensions),
    check ((provider='google' and model='gemini-embedding-001')
        or (provider='openai' and model in ('text-embedding-3-small','text-embedding-3-large')))
);
alter table public.ai_embedding_configurations enable row level security;
revoke all on public.ai_embedding_configurations from public,anon,authenticated,service_role;

insert into public.ai_embedding_configurations(provider,model,dimensions)
values ('google','gemini-embedding-001',768),('google','gemini-embedding-001',1536),
       ('openai','text-embedding-3-small',768),('openai','text-embedding-3-small',1536),
       ('openai','text-embedding-3-large',768),('openai','text-embedding-3-large',1536);

create table public.ai_embedding_settings (
    singleton boolean primary key default true check(singleton),
    active_configuration_id uuid not null references public.ai_embedding_configurations(id),
    pending_configuration_id uuid references public.ai_embedding_configurations(id),
    updated_at timestamptz not null default now()
);
insert into public.ai_embedding_settings(singleton,active_configuration_id)
select true,id from public.ai_embedding_configurations
where provider='google' and model='gemini-embedding-001' and dimensions=768;
alter table public.ai_embedding_settings enable row level security;
revoke all on public.ai_embedding_settings from public,anon,authenticated,service_role;

create table public.ai_embedding_secret_refs (
    provider text primary key check(provider in ('google','openai')),
    secret_id uuid not null,
    updated_at timestamptz not null default now()
);
insert into public.ai_embedding_secret_refs(provider,secret_id)
select 'google',vault.create_secret(d.decrypted_secret,'portfolio-embedding-google','Server-side résumé embedding API key')
from public.ai_provider_secret_refs r join vault.decrypted_secrets d on d.id=r.secret_id where r.provider='google'
on conflict(provider) do nothing;
alter table public.ai_embedding_secret_refs enable row level security;
revoke all on public.ai_embedding_secret_refs from public,anon,authenticated,service_role;

alter table public.ingestion_attempts add column embedding_configuration_id uuid
    references public.ai_embedding_configurations(id);
update public.ingestion_attempts set embedding_configuration_id=(
    select active_configuration_id from public.ai_embedding_settings where singleton
);
alter table public.ingestion_attempts alter column embedding_configuration_id set not null;

alter table public.prepared_resume_chunks alter column embedding type extensions.vector
    using embedding::extensions.vector;
alter table public.resume_chunks alter column embedding type extensions.vector
    using embedding::extensions.vector;
drop function public.lookup_semantic_answer(uuid,text,uuid[],text,extensions.vector,double precision);
drop function public.store_semantic_answer(uuid,text,uuid[],text,extensions.vector,text,integer);
alter table public.semantic_answer_cache alter column query_embedding type extensions.vector
    using query_embedding::extensions.vector;

create or replace function public.default_resume_embedding_configuration()
returns trigger language plpgsql security definer set search_path='' as $$
begin
    if new.embedding_configuration_id is null then
        select coalesce(pending_configuration_id,active_configuration_id)
          into new.embedding_configuration_id from public.ai_embedding_settings where singleton;
    end if;
    if new.embedding_configuration_id is null then
        raise exception 'No résumé embedding configuration is active' using errcode='55000';
    end if;
    return new;
end;
$$;
create trigger ingestion_attempt_embedding_configuration
before insert on public.ingestion_attempts for each row
execute function public.default_resume_embedding_configuration();

create or replace function public.read_ai_embedding_settings()
returns jsonb language sql stable security definer set search_path='' as $$
    select jsonb_build_object('active',jsonb_build_object('provider',a.provider,'model',a.model,'dimensions',a.dimensions),
      'pending',case when p.id is null then null else jsonb_build_object('provider',p.provider,'model',p.model,'dimensions',p.dimensions) end)
    from public.ai_embedding_settings s
    join public.ai_embedding_configurations a on a.id=s.active_configuration_id
    left join public.ai_embedding_configurations p on p.id=s.pending_configuration_id where s.singleton;
$$;

create or replace function public.read_ai_embedding_provider_settings()
returns jsonb language sql stable security definer set search_path='' as $$
    select jsonb_build_object('embedding',public.read_ai_embedding_settings(), 'configuredProviders',jsonb_build_object(
      'google',exists(select 1 from public.ai_embedding_secret_refs where provider='google'),
      'openai',exists(select 1 from public.ai_embedding_secret_refs where provider='openai')));
$$;

create or replace function public.save_ai_embedding_settings(p_provider text,p_model text,p_dimensions integer)
returns boolean language plpgsql volatile security definer set search_path='' as $$
declare selected_id uuid;
begin
    select id into selected_id from public.ai_embedding_configurations
      where provider=p_provider and model=p_model and dimensions=p_dimensions;
    if selected_id is null then return false; end if;
    update public.ai_embedding_settings set pending_configuration_id=case
      when selected_id=active_configuration_id then null else selected_id end,updated_at=now() where singleton;
    return found;
end;
$$;

create or replace function public.read_resume_embedding_configuration(p_ingestion_id uuid)
returns jsonb language sql stable security definer set search_path='' as $$
    select jsonb_build_object('provider',c.provider,'model',c.model,'dimensions',c.dimensions)
    from public.ingestion_attempts a join public.ai_embedding_configurations c on c.id=a.embedding_configuration_id
    where a.id=p_ingestion_id and a.status='prepared';
$$;

create or replace function public.read_ai_embedding_provider_secret(p_provider text)
returns text language plpgsql stable security definer set search_path='' as $$
declare result text;
begin
    if p_provider not in ('google','openai') then return null; end if;
    select d.decrypted_secret into result from public.ai_embedding_secret_refs r
      join vault.decrypted_secrets d on d.id=r.secret_id where r.provider=p_provider;
    return result;
end;
$$;

create or replace function public.save_ai_embedding_provider_secret(p_provider text,p_api_key text)
returns boolean language plpgsql volatile security definer set search_path='' as $$
declare secret_ref uuid;
begin
    if p_provider not in ('google','openai') or p_api_key is null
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

create function public.lookup_semantic_answer(
    p_resume_id uuid,p_intent text,p_evidence_ids uuid[],p_policy_key text,
    p_query_embedding extensions.vector,p_min_similarity double precision
) returns table(id uuid,answer text)
language sql stable security invoker set search_path='' as $$
    select c.id,c.answer from public.semantic_answer_cache c
    where c.resume_id=p_resume_id and c.intent=p_intent and c.evidence_ids=p_evidence_ids and c.policy_key=p_policy_key
      and exists(select from public.resume_chunks r join public.ingestion_attempts a on a.id=r.ingestion_id
        where r.ingestion_id=p_resume_id and a.status='published' and a.reviewed_content_hash is not null)
      and extensions.vector_dims(c.query_embedding)=extensions.vector_dims(p_query_embedding)
      and 1-(c.query_embedding operator(extensions.<=>) p_query_embedding)>=p_min_similarity
    order by c.query_embedding operator(extensions.<=>) p_query_embedding,c.last_accessed_at desc,c.id limit 1;
$$;

create function public.store_semantic_answer(
    p_resume_id uuid,p_intent text,p_evidence_ids uuid[],p_policy_key text,
    p_query_embedding extensions.vector,p_answer text,p_capacity integer
) returns boolean language plpgsql security invoker set search_path='' as $$
begin
    if p_capacity is null or p_capacity<1 or p_evidence_ids is null or cardinality(p_evidence_ids)=0
      or p_query_embedding is null or extensions.vector_norm(p_query_embedding)=0 then return false; end if;
    lock table public.resume_chunks in share mode;
    if cardinality(p_evidence_ids)<>(select count(*) from public.resume_chunks r join public.ingestion_attempts a on a.id=r.ingestion_id
      where r.ingestion_id=p_resume_id and r.id=any(p_evidence_ids) and a.status='published' and a.reviewed_content_hash is not null) then return false; end if;
    lock table public.semantic_answer_cache in share row exclusive mode;
    delete from public.semantic_answer_cache where resume_id<>p_resume_id or policy_key<>p_policy_key;
    delete from public.semantic_answer_cache c where c.id in (select old.id from public.semantic_answer_cache old
      order by old.last_accessed_at desc,old.created_at desc,old.id desc offset (p_capacity-1));
    insert into public.semantic_answer_cache(resume_id,intent,evidence_ids,policy_key,query_embedding,answer)
      values(p_resume_id,p_intent,p_evidence_ids,p_policy_key,p_query_embedding,p_answer);
    return true;
end;
$$;

grant execute on function public.lookup_semantic_answer(uuid,text,uuid[],text,extensions.vector,double precision),
    public.store_semantic_answer(uuid,text,uuid[],text,extensions.vector,text,integer) to service_role;
revoke all on function public.lookup_semantic_answer(uuid,text,uuid[],text,extensions.vector,double precision),
    public.store_semantic_answer(uuid,text,uuid[],text,extensions.vector,text,integer)
    from public,anon,authenticated;

create or replace function public.retrieve_hybrid_resume(
    p_query_embedding extensions.vector,p_query_text text,p_vector_floor double precision default 0,p_candidate_count integer default 20
) returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare result jsonb; active_id uuid; search_query tsquery; active_dimensions integer;
begin
    select s.active_configuration_id,c.dimensions into active_id,active_dimensions
      from public.ai_embedding_settings s join public.ai_embedding_configurations c on c.id=s.active_configuration_id where s.singleton;
    select c.ingestion_id into active_id from public.resume_chunks c join public.ingestion_attempts a on a.id=c.ingestion_id
      where a.status='published' and a.reviewed_content_hash is not null limit 1;
    if p_query_embedding is null or extensions.vector_dims(p_query_embedding) is distinct from active_dimensions
       or extensions.vector_norm(p_query_embedding)=0 or p_vector_floor is null or p_vector_floor not between -1 and 1
       or p_candidate_count is null or p_candidate_count not between 1 and 20 or p_query_text is null or length(p_query_text)>2000 then
      raise exception 'Invalid retrieval parameters or embedding dimensions do not match the active résumé' using errcode='22023';
    end if;
    search_query:=websearch_to_tsquery('pg_catalog.english',p_query_text);
    with eligible as materialized(select c.*,1-(c.embedding operator(extensions.<=>) p_query_embedding) similarity
      from public.resume_chunks c where c.ingestion_id=active_id),
    vector_hits as(select e.id,row_number() over(order by e.similarity desc,e.chunk_index,e.id) rank from eligible e
      where e.similarity between p_vector_floor and 1 order by e.similarity desc,e.chunk_index,e.id limit p_candidate_count),
    text_hits as(select e.id,row_number() over(order by ts_rank_cd(to_tsvector('pg_catalog.english',e.content),search_query) desc,e.chunk_index,e.id) rank
      from eligible e where to_tsvector('pg_catalog.english',e.content) @@ search_query
      order by ts_rank_cd(to_tsvector('pg_catalog.english',e.content),search_query) desc,e.chunk_index,e.id limit p_candidate_count),
    fused as(select coalesce(v.id,t.id) id,v.rank vector_rank,t.rank lexical_rank,
      coalesce(1.0/(60+v.rank),0)+coalesce(1.0/(60+t.rank),0) fusion_score from vector_hits v full outer join text_hits t on t.id=v.id),
    chosen as(select e.id,e.ingestion_id,e.chunk_index,e.content,e.metadata,e.similarity,f.vector_rank,f.lexical_rank,f.fusion_score
      from fused f join eligible e on e.id=f.id order by f.fusion_score desc,e.chunk_index,e.id limit p_candidate_count)
    select coalesce(jsonb_agg(to_jsonb(chosen) order by fusion_score desc,chunk_index,id),'[]'::jsonb) into result from chosen;
    return jsonb_build_object('activeResumeId',active_id,'chunks',result);
end;
$$;

create or replace function public.match_chunks(p_query_embedding extensions.vector,p_min_similarity double precision,p_match_count integer)
returns table(id uuid,ingestion_id uuid,chunk_index integer,content text,metadata jsonb,similarity double precision)
language plpgsql stable security invoker set search_path='' as $$
declare active_dimensions integer;
begin
    select c.dimensions into active_dimensions from public.ai_embedding_settings s
      join public.ai_embedding_configurations c on c.id=s.active_configuration_id where s.singleton;
    if p_query_embedding is null or extensions.vector_dims(p_query_embedding) is distinct from active_dimensions
      or extensions.vector_norm(p_query_embedding)=0 then
      raise exception 'Query embedding dimensions do not match the active résumé' using errcode='22023'; end if;
    if p_min_similarity is null or p_min_similarity not between -1 and 1 or p_match_count is null or p_match_count<1
      then raise exception 'A valid similarity threshold and match count are required' using errcode='22023'; end if;
    return query select scored.id,scored.ingestion_id,scored.chunk_index,scored.content,scored.metadata,scored.similarity
      from (select c.id,c.ingestion_id,c.chunk_index,c.content,c.metadata,1-(c.embedding operator(extensions.<=>) p_query_embedding) similarity
        from public.resume_chunks c join public.ingestion_attempts a on a.id=c.ingestion_id
        where a.status='published' and a.reviewed_content_hash is not null) scored
      where scored.similarity between p_min_similarity and 1
      order by scored.similarity desc,scored.chunk_index,scored.id limit p_match_count;
end;
$$;

create or replace function public.retrieve_prepared_resume_hybrid(
    p_ingestion_id uuid,p_query_embedding extensions.vector,p_query_text text,
    p_vector_floor double precision default 0,p_candidate_count integer default 20
) returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare attempt public.ingestion_attempts%rowtype; result jsonb; search_query tsquery; current_hash bytea; dimensions integer;
begin
    select * into attempt from public.ingestion_attempts where id=p_ingestion_id;
    select c.dimensions into dimensions from public.ai_embedding_configurations c where c.id=attempt.embedding_configuration_id;
    if not found or attempt.status<>'prepared' or attempt.review_stage is distinct from 'testing'
       or attempt.expected_active_ingestion_id is distinct from (select distinct ingestion_id from public.resume_chunks)
       or p_query_embedding is null or extensions.vector_dims(p_query_embedding) is distinct from dimensions
       or extensions.vector_norm(p_query_embedding)=0 or p_vector_floor is null or p_vector_floor not between -1 and 1
       or p_candidate_count is null or p_candidate_count not between 1 and 20 or p_query_text is null or length(p_query_text)>2000 then
      raise sqlstate 'PT409' using message='Prepared résumé is unavailable for testing or embedding dimensions do not match';
    end if;
    select sha256(convert_to(jsonb_agg(content order by chunk_index)::text,'UTF8')) into current_hash
      from public.prepared_resume_chunks where ingestion_id=p_ingestion_id;
    if current_hash is distinct from attempt.approved_content_hash then raise sqlstate 'PT409' using message='Approved prepared résumé has changed'; end if;
    search_query:=websearch_to_tsquery('pg_catalog.english',p_query_text);
    with eligible as materialized(select c.*,1-(c.embedding operator(extensions.<=>) p_query_embedding) similarity
      from public.prepared_resume_chunks c where c.ingestion_id=p_ingestion_id),
    vector_hits as(select e.chunk_index,row_number() over(order by e.similarity desc,e.chunk_index) rank from eligible e
      where e.similarity between p_vector_floor and 1 order by e.similarity desc,e.chunk_index limit p_candidate_count),
    text_hits as(select e.chunk_index,row_number() over(order by ts_rank_cd(to_tsvector('pg_catalog.english',e.content),search_query) desc,e.chunk_index) rank
      from eligible e where to_tsvector('pg_catalog.english',e.content) @@ search_query
      order by ts_rank_cd(to_tsvector('pg_catalog.english',e.content),search_query) desc,e.chunk_index limit p_candidate_count),
    fused as(select coalesce(v.chunk_index,t.chunk_index) chunk_index,v.rank vector_rank,t.rank lexical_rank,
      coalesce(1.0/(60+v.rank),0)+coalesce(1.0/(60+t.rank),0) fusion_score from vector_hits v full outer join text_hits t using(chunk_index)),
    chosen as(select p_ingestion_id ingestion_id,p_ingestion_id::text||':'||e.chunk_index::text id,e.chunk_index,e.content,e.metadata,e.similarity,
      f.vector_rank,f.lexical_rank,f.fusion_score from fused f join eligible e using(chunk_index)
      order by f.fusion_score desc,e.chunk_index limit p_candidate_count)
    select coalesce(jsonb_agg(to_jsonb(chosen) order by fusion_score desc,chunk_index),'[]'::jsonb) into result from chosen;
    return jsonb_build_object('ingestionId',p_ingestion_id,'chunks',result);
end;
$$;

create or replace function public.approve_prepared_resume_chunks(p_ingestion_id uuid,p_contents jsonb,p_embeddings jsonb)
returns jsonb language plpgsql volatile security invoker set search_path='' as $$
declare attempt public.ingestion_attempts%rowtype; updated_count integer; content_hash bytea; current_contents jsonb; reuse_embeddings boolean; dimensions integer;
begin
    lock table public.resume_chunks in share row exclusive mode;
    select * into attempt from public.ingestion_attempts where id=p_ingestion_id for update;
    select c.dimensions into dimensions from public.ai_embedding_configurations c where c.id=attempt.embedding_configuration_id;
    if not found or attempt.status<>'prepared' or not attempt.redacted_preview
      or attempt.expected_active_ingestion_id is distinct from (select distinct ingestion_id from public.resume_chunks)
      or attempt.review_stage not in ('editing','testing') then raise sqlstate 'PT409' using message='Prepared résumé is stale or unavailable'; end if;
    if jsonb_typeof(p_contents) is distinct from 'array' or jsonb_array_length(p_contents)<>attempt.chunk_count
      or exists(select from jsonb_array_elements(p_contents) c where jsonb_typeof(c.value)<>'string' or btrim(c.value #>> '{}')='')
      then raise sqlstate 'PT409' using message='Reviewed chunks do not match the prepared résumé'; end if;
    content_hash:=sha256(convert_to(p_contents::text,'UTF8'));
    if attempt.review_stage='testing' and attempt.approved_content_hash is distinct from content_hash
      then raise sqlstate 'PT409' using message='Return to editing before changing an approved revision'; end if;
    select jsonb_agg(content order by chunk_index) into current_contents from public.prepared_resume_chunks where ingestion_id=p_ingestion_id;
    reuse_embeddings:=current_contents=p_contents and (select count(*)=attempt.chunk_count and bool_and(embedding is not null)
      from public.prepared_resume_chunks where ingestion_id=p_ingestion_id);
    if not reuse_embeddings then
      if jsonb_typeof(p_embeddings) is distinct from 'array' or jsonb_array_length(p_embeddings)<>attempt.chunk_count
        then raise exception 'Expected one embedding per prepared chunk' using errcode='22023'; end if;
      update public.prepared_resume_chunks c set content=reviewed.value,embedding=embedded.value::text::extensions.vector
      from jsonb_array_elements_text(p_contents) with ordinality reviewed(value,ordinality)
      join jsonb_array_elements(p_embeddings) with ordinality embedded(value,ordinality) using(ordinality)
      where c.ingestion_id=p_ingestion_id and c.chunk_index=reviewed.ordinality-1;
      get diagnostics updated_count=row_count;
      if updated_count<>attempt.chunk_count or exists(select from public.prepared_resume_chunks c where c.ingestion_id=p_ingestion_id
         and (c.embedding is null or extensions.vector_dims(c.embedding) is distinct from dimensions or extensions.vector_norm(c.embedding)=0))
        then raise exception 'Missing, invalid, or wrong-dimension prepared chunk embeddings' using errcode='22023'; end if;
    end if;
    update public.ingestion_attempts set review_stage='testing',approved_content_hash=content_hash where id=p_ingestion_id;
    return jsonb_build_object('ingestionId',p_ingestion_id,'reviewStage','testing','chunkCount',attempt.chunk_count,'reusedEmbeddings',reuse_embeddings);
end;
$$;

create or replace function public.publish_resume_preview(p_ingestion_id uuid,p_embeddings jsonb)
returns integer language plpgsql security invoker set search_path='' as $$
declare attempt public.ingestion_attempts%rowtype; dimensions integer; updated_count integer;
begin
    lock table public.resume_chunks in share row exclusive mode;
    select * into attempt from public.ingestion_attempts where id=p_ingestion_id for update;
    select c.dimensions into dimensions from public.ai_embedding_configurations c where c.id=attempt.embedding_configuration_id;
    if attempt.status='published' then return attempt.chunk_count; end if;
    if attempt.id is null or attempt.status<>'prepared' or attempt.chunk_count<1
      or attempt.expected_active_ingestion_id is distinct from (select distinct ingestion_id from public.resume_chunks)
      or jsonb_typeof(p_embeddings) is distinct from 'array' or jsonb_array_length(p_embeddings)<>attempt.chunk_count
      then raise sqlstate 'PT409' using message='Preview is stale or unavailable'; end if;
    update public.prepared_resume_chunks c set embedding=e.value::text::extensions.vector
      from jsonb_array_elements(p_embeddings) with ordinality e(value,ordinality)
      where c.ingestion_id=p_ingestion_id and c.chunk_index=e.ordinality-1;
    get diagnostics updated_count=row_count;
    if updated_count<>attempt.chunk_count or exists(select from public.prepared_resume_chunks c where c.ingestion_id=p_ingestion_id
      and (c.embedding is null or extensions.vector_dims(c.embedding) is distinct from dimensions or extensions.vector_norm(c.embedding)=0))
      then raise exception 'Missing or invalid embeddings for selected model dimensions' using errcode='22023'; end if;
    return public.replace_chunks(p_ingestion_id,attempt.expected_active_ingestion_id);
end;
$$;

create or replace function public.publish_prepared_resume_with_profile_and_access(p_ingestion_id uuid,p_profile jsonb,p_public_pdf_approved boolean)
returns jsonb language plpgsql volatile security invoker set search_path='' as $$
declare attempt public.ingestion_attempts%rowtype; contents jsonb; published_count integer; dimensions integer;
begin
    lock table public.resume_chunks in share row exclusive mode;
    if p_public_pdf_approved is null or jsonb_typeof(p_profile) is distinct from 'object' or octet_length(p_profile::text)>65536
      then raise sqlstate 'PT400' using message='The profile or original CV access choice is invalid'; end if;
    select * into attempt from public.ingestion_attempts where id=p_ingestion_id for update;
    select c.dimensions into dimensions from public.ai_embedding_configurations c where c.id=attempt.embedding_configuration_id;
    select jsonb_agg(content order by chunk_index) into contents from public.prepared_resume_chunks where ingestion_id=p_ingestion_id;
    if attempt.id is null or attempt.status<>'prepared' or attempt.review_stage is distinct from 'profile_review'
      or attempt.expected_active_ingestion_id is distinct from (select distinct ingestion_id from public.resume_chunks)
      or jsonb_array_length(contents) is distinct from attempt.chunk_count
      or attempt.approved_content_hash is distinct from sha256(convert_to(contents::text,'UTF8'))
      or exists(select from public.prepared_resume_chunks c where c.ingestion_id=p_ingestion_id
        and (c.embedding is null or extensions.vector_dims(c.embedding) is distinct from dimensions or extensions.vector_norm(c.embedding)=0))
      then raise sqlstate 'PT409' using message='Prepared résumé or profile is no longer ready to publish'; end if;
    published_count:=public.publish_reviewed_resume(p_ingestion_id,contents,null);
    perform public.publish_portfolio_profile(p_ingestion_id,p_profile);
    update public.ingestion_attempts set public_download_approved=p_public_pdf_approved where id=p_ingestion_id;
    update public.ai_embedding_settings set active_configuration_id=attempt.embedding_configuration_id,
      pending_configuration_id=case when pending_configuration_id=attempt.embedding_configuration_id then null else pending_configuration_id end,
      updated_at=now() where singleton;
    delete from public.semantic_answer_cache;
    return jsonb_build_object('status','published','chunkCount',published_count);
end;
$$;

revoke all on function public.read_ai_embedding_settings(),public.read_ai_embedding_provider_settings(),
  public.save_ai_embedding_settings(text,text,integer),public.read_resume_embedding_configuration(uuid),
  public.read_ai_embedding_provider_secret(text),public.save_ai_embedding_provider_secret(text,text)
  from public,anon,authenticated,service_role;
grant execute on function public.read_ai_embedding_settings(),public.read_ai_embedding_provider_settings(),
  public.save_ai_embedding_settings(text,text,integer),public.read_resume_embedding_configuration(uuid),
  public.read_ai_embedding_provider_secret(text),public.save_ai_embedding_provider_secret(text,text)
  to service_role;
