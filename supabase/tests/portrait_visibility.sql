\set ON_ERROR_STOP on
begin;
-- Isolate the active-version lookup; all changes are rolled back below.
delete from public.resume_chunks;
do $$
declare
    published_id uuid := '30000000-0000-4000-8000-000000000001';
    stale_id uuid := '30000000-0000-4000-8000-000000000002';
    result jsonb;
    portrait_path text := 'portraits/30000000-0000-4000-8000-000000000001/30000000-0000-4000-8000-000000000003.jpg';
begin
    if has_function_privilege('anon','public.set_active_portfolio_portrait_visibility(uuid,boolean)','EXECUTE')
       or has_function_privilege('authenticated','public.set_active_portfolio_portrait_visibility(uuid,boolean)','EXECUTE')
       or not has_function_privilege('service_role','public.set_active_portfolio_portrait_visibility(uuid,boolean)','EXECUTE') then
        raise exception 'Photo visibility changes must be executable only by the service role';
    end if;
    if (select column_default is null or is_nullable <> 'NO'
        from information_schema.columns
        where table_schema='public' and table_name='portfolio_profiles' and column_name='portrait_visible') then
        raise exception 'Photo visibility must be non-null with a false default';
    end if;

    insert into public.ingestion_attempts(id,filename,storage_path,status,chunk_count,reviewed_content_hash)
    values(published_id,'visible.pdf','imports/visible.pdf','published',1,'\x01');
    insert into public.resume_chunks(ingestion_id,chunk_index,content,metadata,embedding)
    values(published_id,0,'Published résumé text','{}',
      ('[' || '1,' || repeat('0,',766) || '0]')::extensions.vector);
    insert into public.portfolio_profiles(ingestion_id,profile)
    values(published_id,jsonb_build_object('name','Test Person','portrait',portrait_path));

    if (select portrait_visible from public.portfolio_profiles where ingestion_id=published_id) then
        raise exception 'New profile photos must default to private';
    end if;
    -- Simulate an existing public portrait profile after the migration backfill.
    update public.portfolio_profiles set portrait_visible=true where ingestion_id=published_id;
    result := public.read_active_portfolio_profile();
    if result->>'portraitVisible' <> 'true' then
        raise exception 'Existing portrait profile should retain public visibility after migration';
    end if;

    perform public.set_active_portfolio_portrait_visibility(published_id,false);
    if (select portrait_visible from public.portfolio_profiles where ingestion_id=published_id) then
        raise exception 'Photo visibility was not disabled';
    end if;
    perform public.set_active_portfolio_portrait_visibility(published_id,true);
    if not (select portrait_visible from public.portfolio_profiles where ingestion_id=published_id) then
        raise exception 'Photo visibility was not enabled';
    end if;

    perform public.publish_portfolio_profile(published_id,
      jsonb_build_object('name','Test Person','portrait','portraits/' || published_id::text || '/30000000-0000-4000-8000-000000000004.jpg'));
    if (select portrait_visible from public.portfolio_profiles where ingestion_id=published_id) then
        raise exception 'A replacement photo must start hidden';
    end if;
    perform public.set_active_portfolio_portrait_visibility(published_id,true);
    perform public.publish_portfolio_profile(published_id,
      jsonb_build_object('name','Updated Person','portrait','portraits/' || published_id::text || '/30000000-0000-4000-8000-000000000004.jpg'));
    if not (select portrait_visible from public.portfolio_profiles where ingestion_id=published_id) then
        raise exception 'Editing other profile fields must preserve photo visibility';
    end if;

    begin
        perform public.set_active_portfolio_portrait_visibility(stale_id,true);
        raise exception 'Expected stale profile id to be rejected';
    exception when sqlstate 'PT409' then null;
    end;

    update public.portfolio_profiles set profile='{"name":"Test Person"}' where ingestion_id=published_id;
    begin
        perform public.set_active_portfolio_portrait_visibility(published_id,true);
        raise exception 'Expected enabling without a profile photo to be rejected';
    exception when sqlstate 'PT400' then null;
    end;
end;
$$;
rollback;
