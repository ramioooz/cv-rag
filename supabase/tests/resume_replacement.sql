\set ON_ERROR_STOP on
begin;
set local statement_timeout = '15s';

create function pg_temp.fail_replacement_profile() returns trigger language plpgsql as $$
begin
    if new.profile->>'name' = 'Forced failure' then
        if (public.read_active_portfolio_profile()->>'activeResumeId')::uuid <> new.ingestion_id then
            raise exception 'Fixture did not reach the post-chunk activation phase';
        end if;
        raise exception 'Forced profile failure after chunk activation';
    end if;
    return new;
end;
$$;
create trigger replacement_failure_fixture before insert on public.portfolio_profiles
    for each row execute function pg_temp.fail_replacement_profile();

create function pg_temp.approve_replacement(p_id uuid,p_contents jsonb,p_profile jsonb,p_contact boolean,p_portrait jsonb,p_download boolean)
returns jsonb language plpgsql as $$
declare state jsonb;
begin
    state:=public.save_resume_replacement_chunks(p_id,(public.read_resume_replacement(p_id)->>'revision')::bigint,p_contents);
    state:=public.approve_resume_replacement_chunks(p_id,(state->>'revision')::bigint);
    state:=public.save_resume_replacement_profile(p_id,(state->>'revision')::bigint,p_profile,p_contact,p_portrait,p_download);
    return public.approve_resume_replacement_profile(p_id,(state->>'revision')::bigint);
end;
$$;

do $$
declare
    first_id uuid; next_id uuid; third_id uuid; failed_id uuid;
    draft jsonb; saved jsonb; claim jsonb; receipt jsonb; before_state jsonb;
    initial_photo text; kept_photo text; uploaded_photo text;
    profile jsonb := '{"name":"Alex Example","title":"Senior Engineer","experience":[],"projects":[],"skills":["TypeScript"],"contact":{"email":"public@example.test"}}';
    chunk jsonb := '[{"content":"Senior engineer at Example Works. Built reporting systems.","metadata":{"section":"Experience","page":1,"slug":"experience-1"}}]';
    contents jsonb := '["Senior engineer at Example Works. Built reporting systems."]';
    expanded_contents jsonb := '["Senior engineer at Example Works.","Built reporting systems."]';
    vectors jsonb := jsonb_build_array(('[1,' || repeat('0,',766) || '0]')::jsonb);
begin
    if has_table_privilege('anon','public.resume_replacement_drafts','SELECT')
       or has_function_privilege('authenticated','public.initialize_resume_replacement(uuid)','EXECUTE') then
        raise exception 'Replacement drafts must be service-only';
    end if;

    first_id := (public.stage_redacted_resume_preview('initial.pdf','fixtures/initial.pdf',chunk)->>'ingestionId')::uuid;
    insert into storage.objects(bucket_id,name) values('resumes','fixtures/initial.pdf');
    draft := public.initialize_resume_replacement(first_id);
    if draft->'profile' is distinct from 'null'::jsonb or draft->>'workflowStage'<>'prepared' or draft->>'downloadApproved'<>'false' then raise exception 'Initial draft must start with only prepared chunks'; end if;
    draft:=public.save_resume_replacement_chunks(first_id,0,expanded_contents);
    if jsonb_array_length(draft->'chunks')<>2 then raise exception 'Chunk addition was not saved'; end if;
    draft:=public.save_resume_replacement_chunks(first_id,(draft->>'revision')::bigint,contents);
    if jsonb_array_length(draft->'chunks')<>1 then raise exception 'Chunk removal was not saved'; end if;
    begin
        perform public.claim_resume_replacement(first_id,(draft->>'revision')::bigint,draft->>'reviewHash');
        raise exception 'Publication accepted before chunk and profile approval';
    exception when sqlstate 'PT400' then null; end;
    saved := pg_temp.approve_replacement(first_id,contents,profile,true,'{"mode":"none"}',true);
    if saved->>'workflowStage'<>'profile_approved' then raise exception 'Profile approval did not advance workflow'; end if;
    claim := public.claim_resume_replacement(first_id,(saved->>'revision')::bigint,saved->>'reviewHash');
    if public.claim_resume_replacement(first_id,(saved->>'revision')::bigint,saved->>'reviewHash')->>'status'<>'publishing' then raise exception 'Concurrent claim repeated work'; end if;
    receipt := public.publish_resume_replacement(first_id,(saved->>'revision')::bigint,saved->>'reviewHash',(claim->>'leaseToken')::uuid,vectors,null);
    if receipt->>'isCurrent'<>'true' or public.read_active_portfolio_release()->'state'->>'status'<>'published'
       or public.read_active_portfolio_release()->'download'->>'approved'<>'true' then raise exception 'Initial release was incomplete'; end if;
    if public.claim_resume_replacement(first_id,(public.read_resume_replacement(first_id)->>'revision')::bigint,
        public.read_resume_replacement(first_id)->>'reviewHash')->>'status'<>'published' then raise exception 'Successful retry was not a receipt'; end if;

    initial_photo := 'portraits/'||first_id||'/11111111-1111-4111-8111-111111111111.jpg';
    insert into storage.objects(bucket_id,name) values('files',initial_photo);
    perform public.publish_portfolio_profile(first_id,profile||jsonb_build_object('portrait',initial_photo));
    before_state := public.read_active_portfolio_release();
    next_id := (public.stage_redacted_resume_preview('replacement.pdf','fixtures/next.pdf',chunk)->>'ingestionId')::uuid;
    insert into storage.objects(bucket_id,name) values('resumes','fixtures/next.pdf');
    draft := public.initialize_resume_replacement(next_id);
    if draft->>'downloadApproved'<>'false' or draft->'portraitChoice'->>'mode'<>'keep'
       or draft->'profile' is distinct from 'null'::jsonb or public.read_active_portfolio_release()<>before_state then
        raise exception 'Preparing a replacement changed live state or exposed a profile before chunk approval';
    end if;
    saved := public.save_resume_replacement_chunks(next_id,0,contents);
    begin
        perform public.save_resume_replacement_chunks(next_id,0,contents);
        raise exception 'Stale candidate revision accepted';
    exception when sqlstate 'PT409' then null; end;
    saved := public.approve_resume_replacement_chunks(next_id,(saved->>'revision')::bigint);
    if saved->>'workflowStage'<>'chunks_approved' or saved->'profile' is distinct from 'null'::jsonb then raise exception 'Chunk approval exposed a profile early'; end if;
    saved := public.save_resume_replacement_profile(next_id,(saved->>'revision')::bigint,profile,false,'{"mode":"keep"}',false);
    saved := public.approve_resume_replacement_profile(next_id,(saved->>'revision')::bigint);
    saved := public.save_resume_replacement_chunks(next_id,(saved->>'revision')::bigint,contents);
    if saved->>'workflowStage'<>'prepared' or saved->'profile' is distinct from 'null'::jsonb then raise exception 'Chunk edits retained a stale profile approval'; end if;
    saved := public.approve_resume_replacement_chunks(next_id,(saved->>'revision')::bigint);
    saved := public.save_resume_replacement_profile(next_id,(saved->>'revision')::bigint,profile,false,'{"mode":"keep"}',false);
    saved := public.approve_resume_replacement_profile(next_id,(saved->>'revision')::bigint);
    claim := public.claim_resume_replacement(next_id,(saved->>'revision')::bigint,saved->>'reviewHash');
    begin
        perform public.save_resume_replacement_profile(next_id,(saved->>'revision')::bigint,profile,false,'{"mode":"keep"}',false);
        raise exception 'Candidate edited during publication';
    exception when sqlstate 'PT409' then null; end;
    begin
        perform public.publish_resume_replacement(next_id,(saved->>'revision')::bigint,saved->>'reviewHash',(claim->>'leaseToken')::uuid,'[[1]]',null);
        raise exception 'Invalid vectors or missing kept photo accepted';
    exception when others then
        if sqlerrm='Invalid vectors or missing kept photo accepted' then raise; end if;
    end;
    if public.read_active_portfolio_release()<>before_state then raise exception 'Failed activation changed the live release'; end if;
    kept_photo := 'portraits/'||next_id||'/22222222-2222-4222-8222-222222222222.jpg';
    insert into storage.objects(bucket_id,name) values('files',kept_photo);
    begin
        perform public.publish_resume_replacement(next_id,(saved->>'revision')::bigint,saved->>'reviewHash',(claim->>'leaseToken')::uuid,'[[1]]',kept_photo);
        raise exception 'Wrong vector dimensions accepted';
    exception when data_exception then null; end;
    if public.read_active_portfolio_release()<>before_state then raise exception 'Invalid vectors changed live state'; end if;
    receipt := public.publish_resume_replacement(next_id,(saved->>'revision')::bigint,saved->>'reviewHash',(claim->>'leaseToken')::uuid,vectors,kept_photo);
    if public.read_active_portfolio_profile()->'profile' ? 'contact'
       or public.read_active_resume_download()->>'approved'<>'false'
       or public.read_active_portfolio_profile()->'profile'->>'portrait'<>kept_photo then raise exception 'Replacement choices were not activated together'; end if;
    if public.claim_resume_replacement(first_id,(public.read_resume_replacement(first_id)->>'revision')::bigint,
        public.read_resume_replacement(first_id)->>'reviewHash')->'receipt'->>'isCurrent'<>'false' then raise exception 'Historical retry claimed to be live'; end if;

    third_id := (public.stage_redacted_resume_preview('third.pdf','fixtures/third.pdf',chunk)->>'ingestionId')::uuid;
    insert into storage.objects(bucket_id,name) values('resumes','fixtures/third.pdf');
    draft := public.initialize_resume_replacement(third_id);
    saved := pg_temp.approve_replacement(third_id,contents,profile,true,'{"mode":"none"}',false);
    perform public.set_resume_download_consent(next_id,true);
    begin
        perform public.save_resume_replacement_profile(third_id,(saved->>'revision')::bigint,profile,true,'{"mode":"none"}',false);
        raise exception 'Changed live consent accepted';
    exception when sqlstate 'PT409' then null; end;
    perform public.set_resume_download_consent(next_id,false);
    perform public.publish_portfolio_profile(next_id,profile||jsonb_build_object('portrait',kept_photo,'title','Updated title'));
    begin
        perform public.claim_resume_replacement(third_id,(saved->>'revision')::bigint,saved->>'reviewHash');
        raise exception 'Changed live profile accepted';
    exception when sqlstate 'PT409' then null; end;

    failed_id := (public.stage_redacted_resume_preview('failure.pdf','fixtures/failure.pdf',chunk)->>'ingestionId')::uuid;
    insert into storage.objects(bucket_id,name) values('resumes','fixtures/failure.pdf');
    draft := public.initialize_resume_replacement(failed_id);
    uploaded_photo := 'portraits/'||failed_id||'/33333333-3333-4333-8333-333333333333.jpg';
    insert into storage.objects(bucket_id,name) values('files',uploaded_photo);
    saved := pg_temp.approve_replacement(failed_id,contents,jsonb_set(profile,'{name}','"Forced failure"'),true,jsonb_build_object('mode','upload','path',uploaded_photo),true);
    claim := public.claim_resume_replacement(failed_id,(saved->>'revision')::bigint,saved->>'reviewHash');
    before_state := public.read_active_portfolio_release();
    begin
        perform public.publish_resume_replacement(failed_id,(saved->>'revision')::bigint,saved->>'reviewHash',(claim->>'leaseToken')::uuid,vectors,uploaded_photo);
        raise exception 'Expected fixture activation failure';
    exception when others then
        if sqlerrm<>'Forced profile failure after chunk activation' then raise; end if;
    end;
    if public.read_active_portfolio_release()<>before_state
       or not exists(select from public.prepared_resume_chunks where ingestion_id=failed_id) then raise exception 'Profile failure did not roll back chunk movement'; end if;
    perform public.release_resume_replacement_claim(failed_id,(claim->>'leaseToken')::uuid,'Local fixture failure');
    saved := pg_temp.approve_replacement(failed_id,contents,profile,true,jsonb_build_object('mode','upload','path',uploaded_photo),true);
    claim := public.claim_resume_replacement(failed_id,(saved->>'revision')::bigint,saved->>'reviewHash');
    receipt := public.publish_resume_replacement(failed_id,(saved->>'revision')::bigint,saved->>'reviewHash',(claim->>'leaseToken')::uuid,vectors,uploaded_photo);
    if public.read_active_portfolio_profile()->'profile'->>'portrait'<>uploaded_photo then raise exception 'Uploaded portrait not selected'; end if;
    raise notice 'Initial and replacement activation, live preservation, privacy, stale edits, leases, receipts and rollback passed';
end;
$$;
rollback;
