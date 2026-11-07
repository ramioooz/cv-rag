create table public.semantic_answer_cache (
    id uuid primary key default gen_random_uuid(),
    resume_id uuid not null references public.ingestion_attempts (id) on delete cascade,
    intent text not null check (intent in ('skills', 'projects', 'education', 'certifications')),
    evidence_ids uuid[] not null check (cardinality(evidence_ids) > 0),
    policy_key text not null check (policy_key ~ '^[0-9a-f]{64}$'),
    query_embedding extensions.vector(768) not null
        check (extensions.vector_norm(query_embedding) > 0),
    answer text not null check (btrim(answer) <> '' and length(answer) <= 8192),
    created_at timestamptz not null default clock_timestamp(),
    last_accessed_at timestamptz not null default clock_timestamp()
);

alter table public.semantic_answer_cache enable row level security;
revoke all on table public.semantic_answer_cache from public, anon, authenticated, service_role;
grant select, insert, update, delete on table public.semantic_answer_cache to service_role;

create function public.lookup_semantic_answer(
    p_resume_id uuid, p_intent text, p_evidence_ids uuid[], p_policy_key text,
    p_query_embedding extensions.vector, p_min_similarity double precision
)
returns table (id uuid, answer text)
language sql
stable
security invoker
set search_path = ''
as $$
    select c.id, c.answer
    from public.semantic_answer_cache as c
    where c.resume_id = p_resume_id
      and c.intent = p_intent
      and c.evidence_ids = p_evidence_ids
      and c.policy_key = p_policy_key
      and exists (
          select from public.resume_chunks as r
          join public.ingestion_attempts as a on a.id = r.ingestion_id
          where r.ingestion_id = p_resume_id
            and a.status = 'published' and a.reviewed_content_hash is not null
      )
      and 1 - (c.query_embedding operator(extensions.<=>) p_query_embedding) >= p_min_similarity
    order by c.query_embedding operator(extensions.<=>) p_query_embedding,
             c.last_accessed_at desc, c.id
    limit 1;
$$;

create function public.touch_semantic_answer(
    p_id uuid, p_resume_id uuid, p_intent text, p_evidence_ids uuid[], p_policy_key text
)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
begin
    -- Reject candidates superseded while the application was checking their text.
    lock table public.resume_chunks in share mode;
    update public.semantic_answer_cache as c
    set last_accessed_at = clock_timestamp()
    where c.id = p_id
      and c.resume_id = p_resume_id
      and c.intent = p_intent
      and c.evidence_ids = p_evidence_ids
      and c.policy_key = p_policy_key
      and exists (
          select from public.resume_chunks as r
          join public.ingestion_attempts as a on a.id = r.ingestion_id
          where r.ingestion_id = p_resume_id
            and a.status = 'published' and a.reviewed_content_hash is not null
      );
    return found;
end;
$$;

create function public.store_semantic_answer(
    p_resume_id uuid, p_intent text, p_evidence_ids uuid[], p_policy_key text,
    p_query_embedding extensions.vector, p_answer text, p_capacity integer
)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
begin
    if p_capacity is null or p_capacity < 1
       or p_evidence_ids is null or cardinality(p_evidence_ids) = 0 then
        return false;
    end if;

    -- The existing publisher takes a conflicting lock before changing the active resume.
    lock table public.resume_chunks in share mode;
    if cardinality(p_evidence_ids) <> (
        select count(*) from public.resume_chunks as r
        join public.ingestion_attempts as a on a.id = r.ingestion_id
        where r.ingestion_id = p_resume_id and r.id = any(p_evidence_ids)
          and a.status = 'published' and a.reviewed_content_hash is not null
    ) then
        return false;
    end if;

    -- Serialize the capacity check with inserts and last-access updates.
    lock table public.semantic_answer_cache in share row exclusive mode;
    delete from public.semantic_answer_cache
    where resume_id <> p_resume_id or policy_key <> p_policy_key;

    delete from public.semantic_answer_cache as c
    where c.id in (
        select old.id from public.semantic_answer_cache as old
        order by old.last_accessed_at desc, old.created_at desc, old.id desc
        offset (p_capacity - 1)
    );

    insert into public.semantic_answer_cache
        (resume_id, intent, evidence_ids, policy_key, query_embedding, answer)
    values (p_resume_id, p_intent, p_evidence_ids, p_policy_key, p_query_embedding, p_answer);
    return true;
end;
$$;

revoke all on function
    public.lookup_semantic_answer(uuid, text, uuid[], text, extensions.vector, double precision),
    public.touch_semantic_answer(uuid, uuid, text, uuid[], text),
    public.store_semantic_answer(uuid, text, uuid[], text, extensions.vector, text, integer)
from public, anon, authenticated, service_role;

grant execute on function
    public.lookup_semantic_answer(uuid, text, uuid[], text, extensions.vector, double precision),
    public.touch_semantic_answer(uuid, uuid, text, uuid[], text),
    public.store_semantic_answer(uuid, text, uuid[], text, extensions.vector, text, integer)
to service_role;
