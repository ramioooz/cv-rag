\set ON_ERROR_STOP on
begin;
do $$
declare result jsonb; vector_value extensions.vector := ('[' || '1,' || repeat('0,',766) || '0]')::extensions.vector;
    opposite_vector extensions.vector := ('[' || '-1,' || repeat('0,',766) || '0]')::extensions.vector;
    staged_id uuid := '10000000-0000-4000-8000-000000000003';
    replacement_id uuid := '10000000-0000-4000-8000-000000000005';
    contents jsonb := '["Senior engineer building ocean sensors.","Leads research on ocean currents."]'::jsonb;
    published_count integer;
begin
    if has_function_privilege('anon','public.admit_provider_request(text,integer,integer)','EXECUTE')
       or has_table_privilege('anon','public.provider_usage_windows','SELECT') then
        raise exception 'Shared usage storage must be service-only';
    end if;
    if has_function_privilege('authenticated','public.retrieve_hybrid_resume(extensions.vector,text,double precision,integer)','EXECUTE') then
        raise exception 'Hybrid retrieval must be service-only';
    end if;
    if has_function_privilege('anon','public.retrieve_prepared_resume_hybrid(uuid,extensions.vector,text,double precision,integer)','EXECUTE')
       or has_function_privilege('authenticated','public.approve_prepared_resume_chunks(uuid,jsonb,jsonb)','EXECUTE') then
        raise exception 'Prepared chunk review functions must be service-only';
    end if;
    delete from public.resume_chunks;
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
    delete from public.resume_chunks where ingestion_id='10000000-0000-4000-8000-000000000002';
    delete from public.resume_chunks;

    insert into public.ingestion_attempts(id,filename,status,chunk_count,redacted_preview,expected_active_ingestion_id,review_stage)
    values(staged_id,'candidate.pdf','prepared',2,true,null,'editing');
    insert into public.prepared_resume_chunks(ingestion_id,chunk_index,content,metadata,embedding) values
      (staged_id,0,'old first text','{}',null),
      (staged_id,1,'old second text','{}',null);
    begin
      perform public.approve_prepared_resume_chunks(staged_id, '["only one chunk"]'::jsonb, '[ [1] ]'::jsonb);
      raise exception 'Mismatched reviewed chunk count was accepted';
    exception when sqlstate 'PT409' then null;
    end;
    perform public.approve_prepared_resume_chunks(staged_id, contents,
      ('[[1,' || repeat('0,',766) || '0],[1,' || repeat('0,',766) || '0]]')::jsonb);
    if (select review_stage from public.ingestion_attempts where id=staged_id) <> 'testing'
       or (select approved_content_hash is null from public.ingestion_attempts where id=staged_id) then
      raise exception 'Approving prepared chunks did not enter testing';
    end if;
    begin
      perform public.publish_reviewed_resume(staged_id,contents,null);
      raise exception 'A first-upload candidate published before test and profile approval';
    exception when sqlstate 'PT409' then null;
    end;
    result := public.retrieve_prepared_resume_hybrid(staged_id, vector_value, 'ocean currents', 0.65, 20);
    if result->>'ingestionId' <> staged_id::text
       or jsonb_array_length(result->'chunks') <> 2
       or exists(select from jsonb_array_elements(result->'chunks') c where c->>'ingestion_id'<>staged_id::text)
       or exists(select from public.resume_chunks where ingestion_id=staged_id) then
      raise exception 'Prepared retrieval did not remain scoped to the candidate: %', result;
    end if;
    perform public.advance_prepared_resume_to_profile_review(staged_id);
    if (select review_stage from public.ingestion_attempts where id=staged_id) <> 'profile_review'
       or jsonb_array_length(public.read_prepared_resume_for_profile(staged_id)->'contents') <> 2 then
      raise exception 'Testing approval did not expose chunks for profile review';
    end if;
    perform public.return_prepared_resume_to_editing(staged_id);
    if (select review_stage from public.ingestion_attempts where id=staged_id) <> 'editing'
       or (select approved_content_hash is not null from public.ingestion_attempts where id=staged_id) then
      raise exception 'Returning to editing did not invalidate the approval';
    end if;
    if not public.prepared_resume_embeddings_match(staged_id,contents) then
      raise exception 'Unchanged approved text did not retain reusable embeddings';
    end if;
    begin
      perform public.retrieve_prepared_resume_hybrid(staged_id, vector_value, 'ocean', 0.65, 20);
      raise exception 'Prepared retrieval was allowed after returning to editing';
    exception when sqlstate 'PT409' then null;
    end;
    begin
      perform public.approve_prepared_resume_chunks('10000000-0000-4000-8000-000000000099', contents,
        ('[[1,' || repeat('0,',766) || '0],[1,' || repeat('0,',766) || '0]]')::jsonb);
      raise exception 'Stale candidate ID was accepted';
    exception when sqlstate 'PT409' then null;
    end;
    insert into public.ingestion_attempts(id,filename,status,chunk_count,redacted_preview,expected_active_ingestion_id)
    values('10000000-0000-4000-8000-000000000004','legacy.pdf','prepared',1,true,null);
    insert into public.prepared_resume_chunks(ingestion_id,chunk_index,content,metadata,embedding)
    values('10000000-0000-4000-8000-000000000004',0,'legacy prepared text','{}',vector_value);
    begin
      perform public.retrieve_prepared_resume_hybrid('10000000-0000-4000-8000-000000000004',vector_value,'legacy',0.65,20);
      raise exception 'A legacy candidate without a review stage was testable';
    exception when sqlstate 'PT409' then null;
    end;
    begin
      perform public.approve_prepared_resume_chunks('10000000-0000-4000-8000-000000000004','["legacy prepared text"]'::jsonb,
        ('[[1,' || repeat('0,',766) || '0]]')::jsonb);
      raise exception 'A legacy candidate without a review stage was approvable';
    exception when sqlstate 'PT409' then null;
    end;
    begin
      perform public.advance_prepared_resume_to_profile_review('10000000-0000-4000-8000-000000000004');
      raise exception 'A legacy candidate without a review stage advanced';
    exception when sqlstate 'PT409' then null;
    end;
    perform public.approve_prepared_resume_chunks(staged_id,contents,null);
    perform public.advance_prepared_resume_to_profile_review(staged_id);
    published_count := public.publish_reviewed_resume(staged_id,contents,null);
    if published_count<>2 or exists(select from public.resume_chunks where ingestion_id<>staged_id)
       or (select status from public.ingestion_attempts where id=staged_id)<>'published' then
      raise exception 'Approved candidate did not publish with its staged embeddings';
    end if;
    insert into public.ingestion_attempts(id,filename,status,chunk_count,redacted_preview,expected_active_ingestion_id,review_stage)
    values(replacement_id,'replacement.pdf','prepared',1,true,staged_id,'editing');
    insert into public.prepared_resume_chunks(ingestion_id,chunk_index,content,metadata,embedding)
    values(replacement_id,0,'replacement text','{}',null);
    published_count := public.publish_reviewed_resume(replacement_id,'["replacement text"]'::jsonb,
      ('[[1,' || repeat('0,',766) || '0]]')::jsonb);
    if published_count<>1 or not exists(select from public.resume_chunks where ingestion_id=replacement_id)
       or (select status from public.ingestion_attempts where id=replacement_id)<>'published' then
      raise exception 'Existing résumé replacement publication path changed';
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
