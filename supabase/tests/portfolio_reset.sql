\set ON_ERROR_STOP on
begin;
do $$
declare
    result jsonb;
    vector_value extensions.vector := ('[' || '1,' || repeat('0,',766) || '0]')::extensions.vector;
    published_id uuid := '20000000-0000-4000-8000-000000000001';
    prepared_id uuid := '20000000-0000-4000-8000-000000000002';
begin
    if has_function_privilege('anon','public.reset_portfolio_data()','EXECUTE')
       or has_function_privilege('authenticated','public.reset_portfolio_data()','EXECUTE')
       or not has_function_privilege('service_role','public.reset_portfolio_data()','EXECUTE') then
        raise exception 'Portfolio reset must be executable only by the service role';
    end if;

    insert into public.ingestion_attempts(id,filename,storage_path,status,chunk_count,reviewed_content_hash,review_stage)
    values
      (published_id,'published.pdf','imports/published.pdf','published',1,'\x01','profile_review'),
      (prepared_id,'prepared.pdf','imports/prepared.pdf','prepared',1,null,'editing');
    update public.ingestion_attempts
    set expected_active_ingestion_id=published_id where id=prepared_id;
    insert into public.resume_chunks(ingestion_id,chunk_index,content,metadata,embedding)
    values(published_id,0,'Published résumé text','{}',vector_value);
    insert into public.prepared_resume_chunks(ingestion_id,chunk_index,content,metadata,embedding)
    values(prepared_id,0,'Prepared résumé text','{}',vector_value);
    insert into public.portfolio_profiles(ingestion_id,profile)
    values(published_id,'{"name":"Test Person","portrait":"portraits/test.jpg"}'::jsonb);
    insert into public.semantic_answer_cache(resume_id,intent,evidence_ids,policy_key,query_embedding,answer)
    select published_id,'skills',array[r.id],repeat('a',64),vector_value,'Test answer'
    from public.resume_chunks r where r.ingestion_id=published_id;
    insert into public.provider_usage_windows(model,window_kind,window_start,requests)
    values('reset-fixture','minute',date_trunc('minute',clock_timestamp()),1);
    insert into public.rate_limits(ip_hash) values('portfolio-reset-fixture');

    result := public.reset_portfolio_data();

    if result->>'deletedIngestionAttempts' <> '2'
       or result->>'deletedResumeChunks' <> '1'
       or result->>'deletedPreparedChunks' <> '1'
       or result->>'deletedProfiles' <> '1'
       or exists(select from public.ingestion_attempts)
       or exists(select from public.resume_chunks)
       or exists(select from public.prepared_resume_chunks)
       or exists(select from public.portfolio_profiles)
       or exists(select from public.semantic_answer_cache) then
        raise exception 'Portfolio reset left résumé data behind or returned incorrect counts: %',result;
    end if;

    if not exists(select from public.provider_usage_windows where model='reset-fixture')
       or not exists(select from public.rate_limits where ip_hash='portfolio-reset-fixture') then
        raise exception 'Portfolio reset must preserve shared quota and rate-limit state';
    end if;
end;
$$;
rollback;
