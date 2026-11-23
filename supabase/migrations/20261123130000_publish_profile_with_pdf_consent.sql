create function public.publish_portfolio_profile_with_access(
    p_ingestion_id uuid, p_profile jsonb, p_public_pdf_approved boolean
)
returns void
language plpgsql
volatile
security invoker
set search_path = ''
as $$
begin
    if p_public_pdf_approved is null then
        raise sqlstate 'PT400' using message = 'Choose whether visitors may view the original CV PDF.';
    end if;

    perform public.publish_portfolio_profile(p_ingestion_id, p_profile);
    update public.ingestion_attempts
    set public_download_approved = p_public_pdf_approved
    where id = p_ingestion_id;
end;
$$;

revoke all on function public.publish_portfolio_profile_with_access(uuid, jsonb, boolean)
from public, anon, authenticated, service_role;
grant execute on function public.publish_portfolio_profile_with_access(uuid, jsonb, boolean)
to service_role;

create or replace function public.prepared_resume_embeddings_match(p_ingestion_id uuid, p_contents jsonb)
returns boolean
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare attempt public.ingestion_attempts%rowtype; current_contents jsonb;
begin
    select * into attempt from public.ingestion_attempts where id = p_ingestion_id;
    if attempt.id is null or attempt.status <> 'prepared'
       or attempt.expected_active_ingestion_id is distinct from (select distinct ingestion_id from public.resume_chunks)
       or (attempt.review_stage is distinct from 'editing' and attempt.review_stage is distinct from 'testing'
           and attempt.review_stage is distinct from 'profile_review')
       or jsonb_typeof(p_contents) is distinct from 'array'
       or jsonb_array_length(p_contents) <> attempt.chunk_count then
        return false;
    end if;
    select jsonb_agg(content order by chunk_index) into current_contents
    from public.prepared_resume_chunks where ingestion_id = p_ingestion_id;
    return current_contents = p_contents and (
        select count(*) = attempt.chunk_count and bool_and(embedding is not null)
        from public.prepared_resume_chunks where ingestion_id = p_ingestion_id
    );
end;
$$;

create or replace function public.approve_prepared_resume_chunks(
    p_ingestion_id uuid, p_contents jsonb, p_embeddings jsonb
) returns jsonb
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
    attempt public.ingestion_attempts%rowtype;
    updated_count integer;
    content_hash bytea;
    current_contents jsonb;
    reuse_embeddings boolean;
begin
    lock table public.resume_chunks in share row exclusive mode;
    select * into attempt from public.ingestion_attempts where id = p_ingestion_id for update;
    if not found or attempt.status <> 'prepared' or not attempt.redacted_preview
       or attempt.expected_active_ingestion_id is distinct from (select distinct ingestion_id from public.resume_chunks)
       or (attempt.review_stage is distinct from 'editing' and attempt.review_stage is distinct from 'testing') then
        raise sqlstate 'PT409' using message = 'Prepared résumé is stale or unavailable';
    end if;
    if jsonb_typeof(p_contents) is distinct from 'array'
       or jsonb_array_length(p_contents) <> attempt.chunk_count
       or exists(select from jsonb_array_elements(p_contents) c where jsonb_typeof(c.value) <> 'string' or btrim(c.value #>> '{}') = '') then
        raise sqlstate 'PT409' using message = 'Reviewed chunks do not match the prepared résumé';
    end if;
    content_hash := sha256(convert_to(p_contents::text, 'UTF8'));
    if attempt.review_stage = 'testing' and attempt.approved_content_hash is distinct from content_hash then
        raise sqlstate 'PT409' using message = 'Return to editing before changing an approved revision';
    end if;
    select jsonb_agg(content order by chunk_index) into current_contents
    from public.prepared_resume_chunks where ingestion_id = p_ingestion_id;
    reuse_embeddings := current_contents = p_contents and (
        select count(*) = attempt.chunk_count and bool_and(embedding is not null)
        from public.prepared_resume_chunks where ingestion_id = p_ingestion_id
    );
    if not reuse_embeddings then
        if jsonb_typeof(p_embeddings) is distinct from 'array' or jsonb_array_length(p_embeddings) <> attempt.chunk_count then
            raise exception 'Expected one embedding per prepared chunk' using errcode = '22023';
        end if;
        update public.prepared_resume_chunks c
        set content = reviewed.value, embedding = embedded.value::text::extensions.vector(768)
        from jsonb_array_elements_text(p_contents) with ordinality reviewed(value, ordinality)
        join jsonb_array_elements(p_embeddings) with ordinality embedded(value, ordinality) using (ordinality)
        where c.ingestion_id = p_ingestion_id and c.chunk_index = reviewed.ordinality - 1;
        get diagnostics updated_count = row_count;
        if updated_count <> attempt.chunk_count or exists(
            select from public.prepared_resume_chunks c where c.ingestion_id = p_ingestion_id
              and (c.embedding is null or extensions.vector_norm(c.embedding) = 0)
        ) then raise exception 'Missing or invalid prepared chunk embeddings' using errcode = '22023'; end if;
    end if;
    update public.ingestion_attempts set review_stage = 'testing', approved_content_hash = content_hash
    where id = p_ingestion_id;
    return jsonb_build_object('ingestionId', p_ingestion_id, 'reviewStage', 'testing',
        'chunkCount', attempt.chunk_count, 'reusedEmbeddings', reuse_embeddings);
end;
$$;

create or replace function public.return_prepared_resume_to_testing(p_ingestion_id uuid) returns jsonb
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare attempt public.ingestion_attempts%rowtype; contents jsonb;
begin
    lock table public.resume_chunks in share row exclusive mode;
    select * into attempt from public.ingestion_attempts where id = p_ingestion_id for update;
    select jsonb_agg(content order by chunk_index) into contents
    from public.prepared_resume_chunks where ingestion_id = p_ingestion_id;
    if attempt.id is null or attempt.status <> 'prepared' or attempt.review_stage is distinct from 'profile_review'
       or attempt.expected_active_ingestion_id is distinct from (select distinct ingestion_id from public.resume_chunks)
       or jsonb_array_length(contents) is distinct from attempt.chunk_count
       or attempt.approved_content_hash is distinct from sha256(convert_to(contents::text, 'UTF8'))
       or exists(select from public.prepared_resume_chunks c where c.ingestion_id = p_ingestion_id
                 and (c.embedding is null or extensions.vector_norm(c.embedding) = 0)) then
        raise sqlstate 'PT409' using message = 'Prepared résumé is not ready to return to testing';
    end if;
    update public.ingestion_attempts set review_stage = 'testing' where id = p_ingestion_id;
    return jsonb_build_object('ingestionId', p_ingestion_id, 'reviewStage', 'testing');
end;
$$;

create or replace function public.advance_prepared_resume_to_profile_review(p_ingestion_id uuid) returns jsonb
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare attempt public.ingestion_attempts%rowtype; contents jsonb;
begin
    lock table public.resume_chunks in share row exclusive mode;
    select * into attempt from public.ingestion_attempts where id = p_ingestion_id for update;
    if not found or attempt.status <> 'prepared' or attempt.review_stage is distinct from 'testing'
       or attempt.expected_active_ingestion_id is distinct from (select distinct ingestion_id from public.resume_chunks) then
        raise sqlstate 'PT409' using message = 'Prepared résumé is not ready for profile review';
    end if;
    select jsonb_agg(content order by chunk_index) into contents
    from public.prepared_resume_chunks where ingestion_id = p_ingestion_id;
    if jsonb_array_length(contents) is distinct from attempt.chunk_count
       or attempt.approved_content_hash is distinct from sha256(convert_to(contents::text, 'UTF8'))
       or exists(select from public.prepared_resume_chunks c where c.ingestion_id = p_ingestion_id
                 and (c.embedding is null or extensions.vector_norm(c.embedding) = 0)) then
        raise sqlstate 'PT409' using message = 'Approved chunk revision changed or is incomplete';
    end if;
    update public.ingestion_attempts set review_stage = 'profile_review' where id = p_ingestion_id;
    return jsonb_build_object('ingestionId', p_ingestion_id, 'reviewStage', 'profile_review');
end;
$$;

create or replace function public.read_prepared_resume_for_profile(p_ingestion_id uuid) returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare attempt public.ingestion_attempts%rowtype; contents jsonb;
begin
    select * into attempt from public.ingestion_attempts where id = p_ingestion_id;
    select jsonb_agg(content order by chunk_index) into contents
    from public.prepared_resume_chunks where ingestion_id = p_ingestion_id;
    if attempt.id is null or attempt.status <> 'prepared' or attempt.review_stage is distinct from 'profile_review'
       or attempt.expected_active_ingestion_id is distinct from (select distinct ingestion_id from public.resume_chunks)
       or jsonb_array_length(contents) is distinct from attempt.chunk_count
       or attempt.approved_content_hash is distinct from sha256(convert_to(contents::text, 'UTF8')) then
        raise sqlstate 'PT409' using message = 'Approved prepared résumé is unavailable for profile review';
    end if;
    return jsonb_build_object('ingestionId', p_ingestion_id, 'reviewStage', attempt.review_stage, 'contents', contents);
end;
$$;

create or replace function public.retrieve_prepared_resume_hybrid(
    p_ingestion_id uuid, p_query_embedding extensions.vector, p_query_text text,
    p_vector_floor double precision default 0, p_candidate_count integer default 20
) returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare attempt public.ingestion_attempts%rowtype; result jsonb; search_query tsquery; current_hash bytea;
begin
    select * into attempt from public.ingestion_attempts where id = p_ingestion_id;
    if not found or attempt.status <> 'prepared' or attempt.review_stage is distinct from 'testing'
       or attempt.expected_active_ingestion_id is distinct from (select distinct ingestion_id from public.resume_chunks)
       or p_query_embedding is null or extensions.vector_dims(p_query_embedding) <> 768
       or extensions.vector_norm(p_query_embedding) = 0 or p_vector_floor is null or p_vector_floor not between -1 and 1
       or p_candidate_count is null or p_candidate_count not between 1 and 20
       or p_query_text is null or length(p_query_text) > 2000 then
        raise sqlstate 'PT409' using message = 'Prepared résumé is not available for testing';
    end if;
    select sha256(convert_to(jsonb_agg(content order by chunk_index)::text, 'UTF8'))
      into current_hash from public.prepared_resume_chunks where ingestion_id = p_ingestion_id;
    if current_hash is distinct from attempt.approved_content_hash then
        raise sqlstate 'PT409' using message = 'Approved prepared résumé has changed';
    end if;
    search_query := websearch_to_tsquery('pg_catalog.english', p_query_text);
    with eligible as materialized (
        select c.*, 1 - (c.embedding operator(extensions.<=>) p_query_embedding) similarity
        from public.prepared_resume_chunks c where c.ingestion_id = p_ingestion_id
    ), vector_hits as (
        select e.chunk_index, row_number() over(order by e.similarity desc, e.chunk_index) rank
        from eligible e where e.similarity between p_vector_floor and 1
        order by e.similarity desc, e.chunk_index limit p_candidate_count
    ), text_hits as (
        select e.chunk_index, row_number() over(order by ts_rank_cd(to_tsvector('pg_catalog.english', e.content), search_query) desc, e.chunk_index) rank
        from eligible e where to_tsvector('pg_catalog.english', e.content) @@ search_query
        order by ts_rank_cd(to_tsvector('pg_catalog.english', e.content), search_query) desc, e.chunk_index limit p_candidate_count
    ), fused as (
        select coalesce(v.chunk_index, t.chunk_index) chunk_index, v.rank vector_rank, t.rank lexical_rank,
          coalesce(1.0 / (60 + v.rank), 0) + coalesce(1.0 / (60 + t.rank), 0) fusion_score
        from vector_hits v full outer join text_hits t using(chunk_index)
    ), chosen as (
        select p_ingestion_id ingestion_id, p_ingestion_id::text || ':' || e.chunk_index::text id,
          e.chunk_index, e.content, e.metadata, e.similarity, f.vector_rank, f.lexical_rank, f.fusion_score
        from fused f join eligible e using(chunk_index)
        order by f.fusion_score desc, e.chunk_index limit p_candidate_count
    ) select coalesce(jsonb_agg(to_jsonb(chosen) order by fusion_score desc, chunk_index), '[]'::jsonb)
      into result from chosen;
    return jsonb_build_object('ingestionId', p_ingestion_id, 'chunks', result);
end;
$$;

create or replace function public.publish_reviewed_resume(p_ingestion_id uuid, p_contents jsonb, p_embeddings jsonb)
returns integer
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare attempt public.ingestion_attempts%rowtype; state jsonb; content_hash bytea; published_count integer;
begin
    lock table public.resume_chunks in share row exclusive mode;
    state := public.read_reviewed_resume(p_ingestion_id, p_contents);
    if state->>'status' = 'published' then return (state->>'chunkCount')::integer; end if;
    select * into attempt from public.ingestion_attempts where id = p_ingestion_id for update;
    content_hash := sha256(convert_to(p_contents::text, 'UTF8'));
    if not found or attempt.status <> 'prepared' or attempt.review_stage is distinct from 'profile_review'
       or attempt.expected_active_ingestion_id is distinct from (select distinct ingestion_id from public.resume_chunks)
       or attempt.approved_content_hash is distinct from content_hash
       or exists(select from public.prepared_resume_chunks c where c.ingestion_id = p_ingestion_id
                 and (c.embedding is null or extensions.vector_norm(c.embedding) = 0)) then
        raise sqlstate 'PT409' using message = 'Approved résumé is stale or incomplete';
    end if;
    published_count := public.replace_chunks(p_ingestion_id, attempt.expected_active_ingestion_id);
    update public.ingestion_attempts
    set reviewed_content_hash = content_hash, publication_failed_at = null, error_summary = null
    where id = p_ingestion_id;
    return published_count;
end;
$$;

create or replace function public.publish_prepared_resume_with_profile_and_access(
    p_ingestion_id uuid, p_profile jsonb, p_public_pdf_approved boolean
)
returns jsonb
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare attempt public.ingestion_attempts%rowtype; contents jsonb; published_count integer;
begin
    lock table public.resume_chunks in share row exclusive mode;
    if p_public_pdf_approved is null or jsonb_typeof(p_profile) is distinct from 'object'
       or octet_length(p_profile::text) > 65536 then
        raise sqlstate 'PT400' using message = 'The profile or original CV access choice is invalid';
    end if;
    select * into attempt from public.ingestion_attempts where id = p_ingestion_id for update;
    select jsonb_agg(content order by chunk_index) into contents
    from public.prepared_resume_chunks where ingestion_id = p_ingestion_id;
    if attempt.id is null or attempt.status <> 'prepared' or attempt.review_stage is distinct from 'profile_review'
       or attempt.expected_active_ingestion_id is distinct from (select distinct ingestion_id from public.resume_chunks)
       or jsonb_array_length(contents) is distinct from attempt.chunk_count
       or attempt.approved_content_hash is distinct from sha256(convert_to(contents::text, 'UTF8'))
       or exists(select from public.prepared_resume_chunks c where c.ingestion_id = p_ingestion_id
                 and (c.embedding is null or extensions.vector_norm(c.embedding) = 0)) then
        raise sqlstate 'PT409' using message = 'Prepared résumé or profile is no longer ready to publish';
    end if;
    published_count := public.publish_reviewed_resume(p_ingestion_id, contents, null);
    perform public.publish_portfolio_profile(p_ingestion_id, p_profile);
    update public.ingestion_attempts set public_download_approved = p_public_pdf_approved where id = p_ingestion_id;
    return jsonb_build_object('status', 'published', 'chunkCount', published_count);
end;
$$;

create or replace function public.read_active_resume_chunks()
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
    select coalesce(
        jsonb_agg(jsonb_build_object('content', c.content, 'metadata', c.metadata) order by c.chunk_index),
        '[]'::jsonb
    )
    from public.resume_chunks as c
    join public.ingestion_attempts as a on a.id = c.ingestion_id
    where a.status = 'published' and a.reviewed_content_hash is not null
      and c.ingestion_id = (select distinct ingestion_id from public.resume_chunks);
$$;

revoke all on function public.publish_prepared_resume_with_profile_and_access(uuid, jsonb, boolean),
    public.read_active_resume_chunks()
from public, anon, authenticated, service_role;
grant execute on function public.publish_prepared_resume_with_profile_and_access(uuid, jsonb, boolean),
    public.read_active_resume_chunks()
to service_role;
