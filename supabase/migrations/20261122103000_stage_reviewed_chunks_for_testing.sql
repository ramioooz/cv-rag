alter table public.ingestion_attempts
    add column review_stage text check (review_stage in ('editing', 'testing', 'profile_review')),
    add column approved_content_hash bytea;

create index prepared_resume_chunks_text_search_idx on public.prepared_resume_chunks
    using gin (to_tsvector('pg_catalog.english', content));

create or replace function public.complete_resume_preparation(p_ingestion_id uuid, p_chunks jsonb)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare active_id uuid;
begin
    if jsonb_typeof(p_chunks) is distinct from 'array' or jsonb_array_length(p_chunks)=0 then
        raise exception 'At least one preview chunk is required' using errcode='22023';
    end if;
    active_id := (select distinct c.ingestion_id from public.resume_chunks c);
    update public.ingestion_attempts set status='prepared',chunk_count=jsonb_array_length(p_chunks),
        finished_at=statement_timestamp(),expected_active_ingestion_id=active_id,redacted_preview=true,
        review_stage='editing',approved_content_hash=null
    where id=p_ingestion_id and status='processing';
    if not found then raise sqlstate 'PT409' using message='This ingestion attempt cannot be prepared'; end if;
    insert into public.prepared_resume_chunks(ingestion_id,chunk_index,content,metadata)
    select p_ingestion_id,(c.ordinality-1)::integer,c.value->>'content',coalesce(c.value->'metadata','{}'::jsonb)
    from jsonb_array_elements(p_chunks) with ordinality c(value,ordinality);
    return jsonb_build_object('ingestionId',p_ingestion_id,'expectedActiveIngestionId',active_id);
end;
$$;

create function public.prepared_resume_embeddings_match(p_ingestion_id uuid, p_contents jsonb) returns boolean
language plpgsql stable security invoker set search_path = '' as $$
declare attempt public.ingestion_attempts%rowtype; current_contents jsonb;
begin
    select * into attempt from public.ingestion_attempts where id=p_ingestion_id;
    if attempt.id is null or attempt.status<>'prepared' or attempt.expected_active_ingestion_id is not null
       or (attempt.review_stage is distinct from 'editing' and attempt.review_stage is distinct from 'testing'
           and attempt.review_stage is distinct from 'profile_review')
       or exists(select from public.resume_chunks)
       or jsonb_typeof(p_contents) is distinct from 'array' or jsonb_array_length(p_contents)<>attempt.chunk_count then
        return false;
    end if;
    select jsonb_agg(content order by chunk_index) into current_contents from public.prepared_resume_chunks where ingestion_id=p_ingestion_id;
    return current_contents=p_contents and (select count(*)=attempt.chunk_count and bool_and(embedding is not null)
        from public.prepared_resume_chunks where ingestion_id=p_ingestion_id);
end;
$$;

create or replace function public.publish_reviewed_resume(p_ingestion_id uuid, p_contents jsonb, p_embeddings jsonb)
returns integer language plpgsql security invoker set search_path = '' as $$
declare state jsonb; attempt public.ingestion_attempts%rowtype; published_count integer; content_hash bytea;
begin
    lock table public.resume_chunks in share row exclusive mode;
    state := public.read_reviewed_resume(p_ingestion_id,p_contents);
    if state->>'status'='published' then return (state->>'chunkCount')::integer; end if;
    select * into attempt from public.ingestion_attempts where id=p_ingestion_id for update;
    content_hash := sha256(convert_to(p_contents::text,'UTF8'));
    if attempt.expected_active_ingestion_id is null then
        if attempt.review_stage is distinct from 'profile_review'
           or attempt.approved_content_hash is distinct from content_hash or exists(
                select from public.prepared_resume_chunks c where c.ingestion_id=p_ingestion_id
                  and (c.embedding is null or extensions.vector_norm(c.embedding)=0)
           ) then raise sqlstate 'PT409' using message='First-upload résumé must pass chunk testing and profile review'; end if;
        published_count := public.replace_chunks(p_ingestion_id,null);
    else
        -- Existing replacement preparation continues to use its prior publish flow.
        update public.prepared_resume_chunks c
        set content=reviewed.value
        from jsonb_array_elements_text(p_contents) with ordinality reviewed(value,ordinality)
        where c.ingestion_id=p_ingestion_id and c.chunk_index=reviewed.ordinality-1;
        published_count := public.publish_resume_preview(p_ingestion_id,p_embeddings);
    end if;
    update public.ingestion_attempts set reviewed_content_hash=content_hash,publication_failed_at=null,error_summary=null
    where id=p_ingestion_id;
    return published_count;
end;
$$;

create function public.approve_prepared_resume_chunks(
    p_ingestion_id uuid, p_contents jsonb, p_embeddings jsonb
) returns jsonb
language plpgsql volatile security invoker set search_path = '' as $$
declare attempt public.ingestion_attempts%rowtype; updated_count integer; content_hash bytea; current_contents jsonb; reuse_embeddings boolean;
begin
    lock table public.resume_chunks in share row exclusive mode;
    select * into attempt from public.ingestion_attempts where id=p_ingestion_id for update;
    if not found or attempt.status <> 'prepared' or not attempt.redacted_preview
       or attempt.expected_active_ingestion_id is not null or exists(select from public.resume_chunks)
       or (attempt.review_stage is distinct from 'editing' and attempt.review_stage is distinct from 'testing')
       then
        raise sqlstate 'PT409' using message='Prepared résumé is stale or unavailable';
    end if;
    if jsonb_typeof(p_contents) is distinct from 'array'
       or jsonb_array_length(p_contents) <> attempt.chunk_count
       or exists(select from jsonb_array_elements(p_contents) c where jsonb_typeof(c.value)<>'string' or btrim(c.value #>> '{}')='') then
        raise sqlstate 'PT409' using message='Reviewed chunks do not match the prepared résumé';
    end if;
    content_hash := sha256(convert_to(p_contents::text,'UTF8'));
    if attempt.review_stage='testing' and attempt.approved_content_hash is distinct from content_hash then
        raise sqlstate 'PT409' using message='Return to editing before changing an approved revision';
    end if;
    select jsonb_agg(content order by chunk_index) into current_contents from public.prepared_resume_chunks where ingestion_id=p_ingestion_id;
    reuse_embeddings := current_contents=p_contents and
      (select count(*)=attempt.chunk_count and bool_and(embedding is not null) from public.prepared_resume_chunks where ingestion_id=p_ingestion_id);
    if not reuse_embeddings then
        if jsonb_typeof(p_embeddings) is distinct from 'array' or jsonb_array_length(p_embeddings) <> attempt.chunk_count then
            raise exception 'Expected one embedding per prepared chunk' using errcode='22023';
        end if;
        update public.prepared_resume_chunks c
        set content=reviewed.value, embedding=embedded.value::text::extensions.vector(768)
        from jsonb_array_elements_text(p_contents) with ordinality reviewed(value,ordinality)
        join jsonb_array_elements(p_embeddings) with ordinality embedded(value,ordinality) using (ordinality)
        where c.ingestion_id=p_ingestion_id and c.chunk_index=reviewed.ordinality-1;
        get diagnostics updated_count=row_count;
        if updated_count<>attempt.chunk_count or exists(
            select from public.prepared_resume_chunks c where c.ingestion_id=p_ingestion_id
              and (c.embedding is null or extensions.vector_norm(c.embedding)=0)
        ) then raise exception 'Missing or invalid prepared chunk embeddings' using errcode='22023'; end if;
    end if;
    update public.ingestion_attempts set review_stage='testing', approved_content_hash=content_hash
    where id=p_ingestion_id;
    return jsonb_build_object('ingestionId',p_ingestion_id,'reviewStage','testing','chunkCount',attempt.chunk_count,'reusedEmbeddings',reuse_embeddings);
end;
$$;

create function public.return_prepared_resume_to_editing(p_ingestion_id uuid) returns jsonb
language plpgsql volatile security invoker set search_path = '' as $$
begin
    update public.ingestion_attempts set review_stage='editing', approved_content_hash=null
    where id=p_ingestion_id and status='prepared' and review_stage in ('testing','profile_review');
    if not found then raise sqlstate 'PT409' using message='Prepared résumé cannot return to editing'; end if;
    return jsonb_build_object('ingestionId',p_ingestion_id,'reviewStage','editing');
end;
$$;

create function public.advance_prepared_resume_to_profile_review(p_ingestion_id uuid) returns jsonb
language plpgsql volatile security invoker set search_path = '' as $$
declare attempt public.ingestion_attempts%rowtype; contents jsonb;
begin
    select * into attempt from public.ingestion_attempts where id=p_ingestion_id for update;
    if not found or attempt.status<>'prepared' or attempt.review_stage is distinct from 'testing'
       or attempt.expected_active_ingestion_id is not null or exists(select from public.resume_chunks) then
        raise sqlstate 'PT409' using message='Prepared résumé is not ready for profile review';
    end if;
    select jsonb_agg(content order by chunk_index) into contents from public.prepared_resume_chunks where ingestion_id=p_ingestion_id;
    if jsonb_array_length(contents) is distinct from attempt.chunk_count
       or attempt.approved_content_hash is distinct from sha256(convert_to(contents::text,'UTF8'))
       or exists(select from public.prepared_resume_chunks c where c.ingestion_id=p_ingestion_id and c.embedding is null) then
        raise sqlstate 'PT409' using message='Approved chunk revision changed or is incomplete';
    end if;
    update public.ingestion_attempts set review_stage='profile_review' where id=p_ingestion_id;
    return jsonb_build_object('ingestionId',p_ingestion_id,'reviewStage','profile_review');
end;
$$;

create function public.read_prepared_resume_for_profile(p_ingestion_id uuid) returns jsonb
language plpgsql stable security invoker set search_path = '' as $$
declare attempt public.ingestion_attempts%rowtype; contents jsonb;
begin
    select * into attempt from public.ingestion_attempts where id=p_ingestion_id;
    select jsonb_agg(content order by chunk_index) into contents from public.prepared_resume_chunks where ingestion_id=p_ingestion_id;
    if attempt.id is null or attempt.status<>'prepared' or attempt.review_stage is distinct from 'profile_review'
       or attempt.expected_active_ingestion_id is not null or exists(select from public.resume_chunks)
       or jsonb_array_length(contents) is distinct from attempt.chunk_count
       or attempt.approved_content_hash is distinct from sha256(convert_to(contents::text,'UTF8')) then
        raise sqlstate 'PT409' using message='Approved prepared résumé is unavailable for profile review';
    end if;
    return jsonb_build_object('ingestionId',p_ingestion_id,'reviewStage',attempt.review_stage,'contents',contents);
end;
$$;

create function public.retrieve_prepared_resume_hybrid(
    p_ingestion_id uuid, p_query_embedding extensions.vector, p_query_text text,
    p_vector_floor double precision default 0, p_candidate_count integer default 20
) returns jsonb
language plpgsql stable security invoker set search_path = '' as $$
declare attempt public.ingestion_attempts%rowtype; result jsonb; search_query tsquery; current_hash bytea;
begin
    select * into attempt from public.ingestion_attempts where id=p_ingestion_id;
    if not found or attempt.status<>'prepared' or attempt.review_stage is distinct from 'testing'
       or attempt.expected_active_ingestion_id is not null or exists(select from public.resume_chunks)
       or p_query_embedding is null or extensions.vector_dims(p_query_embedding)<>768
       or extensions.vector_norm(p_query_embedding)=0 or p_vector_floor is null or p_vector_floor not between -1 and 1
       or p_candidate_count is null or p_candidate_count not between 1 and 20
       or p_query_text is null or length(p_query_text)>2000 then
        raise sqlstate 'PT409' using message='Prepared résumé is not available for testing';
    end if;
    select sha256(convert_to(jsonb_agg(content order by chunk_index)::text,'UTF8'))
      into current_hash from public.prepared_resume_chunks where ingestion_id=p_ingestion_id;
    if current_hash is distinct from attempt.approved_content_hash then
        raise sqlstate 'PT409' using message='Approved prepared résumé has changed';
    end if;
    search_query := websearch_to_tsquery('pg_catalog.english',p_query_text);
    with eligible as materialized (
        select c.*,1-(c.embedding operator(extensions.<=>) p_query_embedding) similarity
        from public.prepared_resume_chunks c where c.ingestion_id=p_ingestion_id
    ), vector_hits as (
        select e.chunk_index,row_number() over(order by e.similarity desc,e.chunk_index) rank
        from eligible e where e.similarity between p_vector_floor and 1
        order by e.similarity desc,e.chunk_index limit p_candidate_count
    ), text_hits as (
        select e.chunk_index,row_number() over(order by ts_rank_cd(to_tsvector('pg_catalog.english',e.content),search_query) desc,e.chunk_index) rank
        from eligible e where to_tsvector('pg_catalog.english',e.content) @@ search_query
        order by ts_rank_cd(to_tsvector('pg_catalog.english',e.content),search_query) desc,e.chunk_index limit p_candidate_count
    ), fused as (
        select coalesce(v.chunk_index,t.chunk_index) chunk_index,v.rank vector_rank,t.rank lexical_rank,
          coalesce(1.0/(60+v.rank),0)+coalesce(1.0/(60+t.rank),0) fusion_score
        from vector_hits v full outer join text_hits t using(chunk_index)
    ), chosen as (
        select p_ingestion_id ingestion_id,p_ingestion_id::text||':'||e.chunk_index::text id,
          e.chunk_index,e.content,e.metadata,e.similarity,f.vector_rank,f.lexical_rank,f.fusion_score
        from fused f join eligible e using(chunk_index)
        order by f.fusion_score desc,e.chunk_index limit p_candidate_count
    ) select coalesce(jsonb_agg(to_jsonb(chosen) order by fusion_score desc,chunk_index),'[]'::jsonb)
      into result from chosen;
    return jsonb_build_object('ingestionId',p_ingestion_id,'chunks',result);
end;
$$;

revoke all on function public.approve_prepared_resume_chunks(uuid,jsonb,jsonb),
    public.prepared_resume_embeddings_match(uuid,jsonb),
    public.return_prepared_resume_to_editing(uuid), public.advance_prepared_resume_to_profile_review(uuid),
    public.read_prepared_resume_for_profile(uuid),
    public.retrieve_prepared_resume_hybrid(uuid,extensions.vector,text,double precision,integer),
    public.publish_reviewed_resume(uuid,jsonb,jsonb)
from public,anon,authenticated,service_role;
grant execute on function public.approve_prepared_resume_chunks(uuid,jsonb,jsonb),
    public.prepared_resume_embeddings_match(uuid,jsonb),
    public.return_prepared_resume_to_editing(uuid), public.advance_prepared_resume_to_profile_review(uuid),
    public.read_prepared_resume_for_profile(uuid),
    public.retrieve_prepared_resume_hybrid(uuid,extensions.vector,text,double precision,integer),
    public.publish_reviewed_resume(uuid,jsonb,jsonb)
to service_role;
