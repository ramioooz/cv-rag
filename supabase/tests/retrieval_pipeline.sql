\set ON_ERROR_STOP on
begin;
do $$
declare result jsonb; vector_value extensions.vector := ('[' || '1,' || repeat('0,',766) || '0]')::extensions.vector;
    opposite_vector extensions.vector := ('[' || '-1,' || repeat('0,',766) || '0]')::extensions.vector;
begin
    if has_function_privilege('anon','public.admit_provider_request(text,integer,integer)','EXECUTE')
       or has_table_privilege('anon','public.provider_usage_windows','SELECT') then
        raise exception 'Shared usage storage must be service-only';
    end if;
    if has_function_privilege('authenticated','public.retrieve_hybrid_resume(extensions.vector,text,double precision,integer)','EXECUTE') then
        raise exception 'Hybrid retrieval must be service-only';
    end if;
    insert into public.ingestion_attempts(id,filename,status,reviewed_content_hash) values
      ('10000000-0000-4000-8000-000000000001','reviewed.pdf','published','\x01'),
      ('10000000-0000-4000-8000-000000000002','unreviewed.pdf','published',null);
    insert into public.resume_chunks(ingestion_id,chunk_index,content,metadata,embedding) values
      ('10000000-0000-4000-8000-000000000001',0,'Researcher at Example. 2020 - Present. Studies ocean currents.','{}',opposite_vector),
      ('10000000-0000-4000-8000-000000000001',1,'Develops sensors.','{}',vector_value),
      ('10000000-0000-4000-8000-000000000002',0,'Ocean currents confidential draft.','{}',vector_value);
    result := public.retrieve_hybrid_resume(vector_value,'ocean OR currents',0.65,20);
    if result->>'activeResumeId' <> '10000000-0000-4000-8000-000000000001'
       or jsonb_array_length(result->'chunks')<>2
       or not exists(select from jsonb_array_elements(result->'chunks') c where c->>'chunk_index'='0' and c->>'lexical_rank'='1')
       or exists(select from jsonb_array_elements(result->'chunks') c where c->>'ingestion_id'<>'10000000-0000-4000-8000-000000000001') then
        raise exception 'Hybrid matching lost lexical evidence or included unreviewed evidence: %',result;
    end if;
    if (public.admit_provider_request('fixture-model',1,2)->>'allowed')::boolean is not true
       or (public.admit_provider_request('fixture-model',1,2)->>'allowed')::boolean is not false then
        raise exception 'Shared minute admission exceeded budget';
    end if;
    update public.provider_usage_windows set requests=2 where model='fixture-model' and window_kind='day';
    delete from public.provider_usage_windows where model='fixture-model' and window_kind='minute';
    if (public.admit_provider_request('fixture-model',10,2)->>'allowed')::boolean is not false then
        raise exception 'Shared daily admission exceeded budget';
    end if;
    perform public.set_provider_cooldown('cooldown-model',60);
    if (public.admit_provider_request('cooldown-model',10,20)->>'allowed')::boolean is not false then
        raise exception 'Shared cooldown was ignored';
    end if;
    raise notice 'Hybrid isolation, lexical recovery and shared quota checks passed';
end;
$$;
rollback;
