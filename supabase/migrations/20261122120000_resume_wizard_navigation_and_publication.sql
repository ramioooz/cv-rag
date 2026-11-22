create function public.return_prepared_resume_to_testing(p_ingestion_id uuid) returns jsonb
language plpgsql volatile security invoker set search_path = '' as $$
declare attempt public.ingestion_attempts%rowtype; contents jsonb;
begin
    lock table public.resume_chunks in share row exclusive mode;
    select * into attempt from public.ingestion_attempts where id=p_ingestion_id for update;
    select jsonb_agg(content order by chunk_index) into contents
      from public.prepared_resume_chunks where ingestion_id=p_ingestion_id;
    if attempt.id is null or attempt.status<>'prepared' or attempt.review_stage is distinct from 'profile_review'
       or attempt.expected_active_ingestion_id is not null or exists(select from public.resume_chunks)
       or jsonb_array_length(contents) is distinct from attempt.chunk_count
       or attempt.approved_content_hash is distinct from sha256(convert_to(contents::text,'UTF8'))
       or exists(select from public.prepared_resume_chunks c where c.ingestion_id=p_ingestion_id
                 and (c.embedding is null or extensions.vector_norm(c.embedding)=0)) then
        raise sqlstate 'PT409' using message='Prepared résumé is not ready to return to testing';
    end if;
    update public.ingestion_attempts set review_stage='testing' where id=p_ingestion_id;
    return jsonb_build_object('ingestionId',p_ingestion_id,'reviewStage','testing');
end;
$$;

create function public.publish_prepared_resume_with_profile(p_ingestion_id uuid, p_profile jsonb) returns jsonb
language plpgsql volatile security invoker set search_path = '' as $$
declare attempt public.ingestion_attempts%rowtype; contents jsonb; published_count integer;
begin
    lock table public.resume_chunks in share row exclusive mode;
    if jsonb_typeof(p_profile) is distinct from 'object' or octet_length(p_profile::text)>65536 then
        raise sqlstate 'PT400' using message='The portfolio profile is invalid or too large';
    end if;
    select * into attempt from public.ingestion_attempts where id=p_ingestion_id for update;
    select jsonb_agg(content order by chunk_index) into contents
      from public.prepared_resume_chunks where ingestion_id=p_ingestion_id;
    if attempt.id is null or attempt.status<>'prepared' or attempt.review_stage is distinct from 'profile_review'
       or attempt.expected_active_ingestion_id is not null or exists(select from public.resume_chunks)
       or jsonb_array_length(contents) is distinct from attempt.chunk_count
       or attempt.approved_content_hash is distinct from sha256(convert_to(contents::text,'UTF8'))
       or exists(select from public.prepared_resume_chunks c where c.ingestion_id=p_ingestion_id
                 and (c.embedding is null or extensions.vector_norm(c.embedding)=0)) then
        raise sqlstate 'PT409' using message='Prepared résumé or profile is no longer ready to publish';
    end if;

    published_count := public.publish_reviewed_resume(p_ingestion_id,contents,null);
    perform public.publish_portfolio_profile(p_ingestion_id,p_profile);
    return jsonb_build_object('status','published','chunkCount',published_count);
end;
$$;

revoke all on function public.return_prepared_resume_to_testing(uuid),
    public.publish_prepared_resume_with_profile(uuid,jsonb)
from public,anon,authenticated,service_role;
grant execute on function public.return_prepared_resume_to_testing(uuid),
    public.publish_prepared_resume_with_profile(uuid,jsonb)
to service_role;
