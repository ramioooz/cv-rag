alter table public.resume_replacement_drafts
    add column workflow_stage text not null default 'prepared'
        check (workflow_stage in ('prepared','chunks_approved','profile_draft','profile_approved','published')),
    add column approved_chunk_hash text,
    add column approved_profile_hash text;

update public.resume_replacement_drafts
set workflow_stage = case when receipt is null then 'prepared' else 'published' end,
    profile = case when receipt is null then '{}'::jsonb else profile end,
    contact_approved = case when receipt is null then false else contact_approved end,
    portrait_choice = case when receipt is null then '{"mode":"none"}'::jsonb else portrait_choice end,
    download_approved = case when receipt is null then false else download_approved end,
    approved_chunk_hash = null,
    approved_profile_hash = null;

create or replace function public.resume_replacement_chunks_hash(p_ingestion_id uuid) returns text
language sql stable security invoker set search_path = '' as $$
    select encode(sha256(convert_to(coalesce(jsonb_agg(jsonb_build_object('content',c.content,'metadata',c.metadata) order by c.chunk_index),'[]'::jsonb)::text,'UTF8')),'hex')
    from public.prepared_resume_chunks c where c.ingestion_id=p_ingestion_id;
$$;

create or replace function public.resume_replacement_profile_hash(p_ingestion_id uuid) returns text
language sql stable security invoker set search_path = '' as $$
    select encode(sha256(convert_to(jsonb_build_object('profile',d.profile,'contact',d.contact_approved,'portrait',d.portrait_choice,
        'sourcePortrait',d.source_portrait,'download',d.download_approved)::text,'UTF8')),'hex')
    from public.resume_replacement_drafts d where d.ingestion_id=p_ingestion_id;
$$;

create or replace function public.resume_replacement_review_hash(p_ingestion_id uuid) returns text
language sql stable security invoker set search_path = '' as $$
    select encode(sha256(convert_to(jsonb_build_object(
        'id',d.ingestion_id,'revision',d.revision,'live',d.live_fingerprint,'stage',d.workflow_stage,
        'chunks',public.resume_replacement_chunks_hash(d.ingestion_id),
        'approvedChunks',d.approved_chunk_hash,'profile',d.profile,'approvedProfile',d.approved_profile_hash,
        'contact',d.contact_approved,'portrait',d.portrait_choice,'sourcePortrait',d.source_portrait,'download',d.download_approved
    )::text,'UTF8')),'hex') from public.resume_replacement_drafts d where d.ingestion_id=p_ingestion_id;
$$;

create or replace function public.read_resume_replacement(p_ingestion_id uuid) returns jsonb
language plpgsql stable security invoker set search_path = '' as $$
declare d public.resume_replacement_drafts%rowtype; current_id uuid;
begin
    select * into d from public.resume_replacement_drafts where ingestion_id=p_ingestion_id;
    if not found then raise sqlstate 'PT404' using message='Replacement draft not found.'; end if;
    current_id := (public.read_active_portfolio_profile()->>'activeResumeId')::uuid;
    return jsonb_build_object(
        'ingestionId',d.ingestion_id,'filename',(select filename from public.ingestion_attempts where id=d.ingestion_id),
        'expectedActiveIngestionId',d.expected_active_ingestion_id,'revision',d.revision,'reviewHash',d.review_hash,
        'workflowStage',d.workflow_stage,'profile',case when d.workflow_stage in ('prepared','chunks_approved') then null else d.profile end,
        'contactApproved',d.contact_approved,'portraitChoice',d.portrait_choice,
        'sourcePortrait',d.source_portrait,'downloadApproved',d.download_approved,
        'status',case when d.receipt is not null then 'published'
            when d.live_fingerprint is distinct from public.resume_replacement_live_fingerprint() then 'stale'
            when d.lease_until>statement_timestamp() then 'publishing' else 'draft' end,
        'receipt',case when d.receipt is null then null else d.receipt||jsonb_build_object('isCurrent',d.ingestion_id=current_id) end,
        'chunks',coalesce((select jsonb_agg(jsonb_build_object('content',c.content,'metadata',c.metadata) order by c.chunk_index)
            from public.prepared_resume_chunks c where c.ingestion_id=d.ingestion_id),'[]'::jsonb)
    );
end;
$$;

create or replace function public.initialize_resume_replacement(p_ingestion_id uuid) returns jsonb
language plpgsql volatile security invoker set search_path = '' as $$
declare a public.ingestion_attempts%rowtype; live jsonb; current_id uuid; portrait text;
begin
    lock table public.resume_chunks in share row exclusive mode;
    if exists(select from public.resume_replacement_drafts where ingestion_id=p_ingestion_id) then
        return public.read_resume_replacement(p_ingestion_id);
    end if;
    select * into a from public.ingestion_attempts where id=p_ingestion_id for update;
    live := public.read_active_portfolio_profile();
    current_id := (live->>'activeResumeId')::uuid;
    if not found or a.status<>'prepared' or not a.redacted_preview or a.chunk_count<1
       or a.expected_active_ingestion_id is distinct from current_id then
        raise sqlstate 'PT409' using message='This preview is stale or unavailable. Prepare the PDF again.';
    end if;
    portrait := live->'profile'->>'portrait';
    insert into public.resume_replacement_drafts(ingestion_id,expected_active_ingestion_id,live_fingerprint,profile,
        contact_approved,portrait_choice,source_portrait)
    values(p_ingestion_id,current_id,public.resume_replacement_live_fingerprint(),'{}'::jsonb,false,
        jsonb_build_object('mode',case when portrait is null then 'none' else 'keep' end),portrait);
    update public.resume_replacement_drafts set review_hash=public.resume_replacement_review_hash(p_ingestion_id) where ingestion_id=p_ingestion_id;
    return public.read_resume_replacement(p_ingestion_id);
end;
$$;

create function public.save_resume_replacement_chunks(p_ingestion_id uuid,p_expected_revision bigint,p_contents jsonb) returns jsonb
language plpgsql volatile security invoker set search_path = '' as $$
declare d public.resume_replacement_drafts%rowtype;
begin
    lock table public.resume_chunks in share row exclusive mode;
    select * into d from public.resume_replacement_drafts where ingestion_id=p_ingestion_id for update;
    perform public.assert_resume_replacement_fresh(d);
    if p_expected_revision is null or d.revision<>p_expected_revision or d.receipt is not null or d.lease_until>clock_timestamp()
       or d.workflow_stage not in ('prepared','chunks_approved','profile_draft','profile_approved') then
        raise sqlstate 'PT409' using message='The candidate chunks changed or are unavailable. Reload the review.';
    end if;
    if jsonb_typeof(p_contents) is distinct from 'array' or jsonb_array_length(p_contents)<1 or jsonb_array_length(p_contents)>256
       or exists(select from jsonb_array_elements(p_contents) c where jsonb_typeof(c)<>'string' or btrim(c#>>'{}')='' or length(c#>>'{}')>16384) then
        raise sqlstate 'PT400' using message='Reviewed chunks do not match the candidate.';
    end if;
    update public.prepared_resume_chunks c set content=v.value,embedding=null
      from jsonb_array_elements_text(p_contents) with ordinality v(value,n)
      where c.ingestion_id=p_ingestion_id and c.chunk_index=v.n-1;
    delete from public.prepared_resume_chunks c where c.ingestion_id=p_ingestion_id and c.chunk_index>=jsonb_array_length(p_contents);
    insert into public.prepared_resume_chunks(ingestion_id,chunk_index,content,metadata)
      select p_ingestion_id,(v.n-1)::integer,v.value,jsonb_build_object('section','Owner added')
      from jsonb_array_elements_text(p_contents) with ordinality v(value,n)
      where not exists(select from public.prepared_resume_chunks c where c.ingestion_id=p_ingestion_id and c.chunk_index=v.n-1);
    update public.ingestion_attempts set chunk_count=jsonb_array_length(p_contents) where id=p_ingestion_id;
    update public.resume_replacement_drafts set revision=revision+1,workflow_stage='prepared',approved_chunk_hash=null,
        approved_profile_hash=null,profile='{}'::jsonb,contact_approved=false,portrait_choice=jsonb_build_object('mode',case when source_portrait is null then 'none' else 'keep' end),download_approved=false,
        lease_token=null,lease_until=null,updated_at=clock_timestamp() where ingestion_id=p_ingestion_id;
    update public.resume_replacement_drafts set review_hash=public.resume_replacement_review_hash(p_ingestion_id) where ingestion_id=p_ingestion_id;
    return public.read_resume_replacement(p_ingestion_id);
end;
$$;

create function public.approve_resume_replacement_chunks(p_ingestion_id uuid,p_expected_revision bigint) returns jsonb
language plpgsql volatile security invoker set search_path = '' as $$
declare d public.resume_replacement_drafts%rowtype;
begin
    lock table public.resume_chunks in share row exclusive mode;
    select * into d from public.resume_replacement_drafts where ingestion_id=p_ingestion_id for update;
    perform public.assert_resume_replacement_fresh(d);
    if d.revision<>p_expected_revision or d.receipt is not null or d.lease_until>clock_timestamp()
       or d.workflow_stage not in ('prepared','chunks_approved')
       or (select count(*) from public.prepared_resume_chunks where ingestion_id=p_ingestion_id)<1 then
        raise sqlstate 'PT409' using message='Save the current chunks and reload before approving them.';
    end if;
    update public.resume_replacement_drafts set workflow_stage='chunks_approved',approved_chunk_hash=public.resume_replacement_chunks_hash(p_ingestion_id),
        approved_profile_hash=null,profile='{}'::jsonb,contact_approved=false,download_approved=false,revision=revision+1,updated_at=clock_timestamp()
        where ingestion_id=p_ingestion_id;
    update public.resume_replacement_drafts set review_hash=public.resume_replacement_review_hash(p_ingestion_id) where ingestion_id=p_ingestion_id;
    return public.read_resume_replacement(p_ingestion_id);
end;
$$;

create function public.save_resume_replacement_profile(p_ingestion_id uuid,p_expected_revision bigint,p_profile jsonb,
    p_contact_approved boolean,p_portrait_choice jsonb,p_download_approved boolean) returns jsonb
language plpgsql volatile security invoker set search_path = '' as $$
declare d public.resume_replacement_drafts%rowtype; mode text; path text;
begin
    select * into d from public.resume_replacement_drafts where ingestion_id=p_ingestion_id for update;
    perform public.assert_resume_replacement_fresh(d);
    if p_expected_revision is null or d.revision<>p_expected_revision or d.receipt is not null or d.lease_until>clock_timestamp()
       or d.workflow_stage not in ('chunks_approved','profile_draft','profile_approved')
       or d.approved_chunk_hash is distinct from public.resume_replacement_chunks_hash(p_ingestion_id) then
        raise sqlstate 'PT409' using message='Approve the current chunks before editing the profile.';
    end if;
    if jsonb_typeof(p_profile) is distinct from 'object' or octet_length(p_profile::text)>65536
       or p_contact_approved is null or p_download_approved is null or jsonb_typeof(p_portrait_choice) is distinct from 'object' then
        raise sqlstate 'PT400' using message='Invalid profile review.';
    end if;
    mode:=p_portrait_choice->>'mode'; path:=p_portrait_choice->>'path';
    if mode is null or mode not in ('none','keep','upload')
       or (mode='keep' and d.source_portrait is null)
       or exists(select from jsonb_object_keys(p_portrait_choice) k where k not in ('mode','path'))
       or (mode<>'upload' and p_portrait_choice ? 'path')
       or (mode='upload' and (path is null or path !~ ('^portraits/'||p_ingestion_id::text||'/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\.jpg$')
           or not exists(select from storage.objects where bucket_id='files' and name=path))) then
        raise sqlstate 'PT400' using message='Choose a permitted replacement portrait.';
    end if;
    update public.resume_replacement_drafts set revision=revision+1,workflow_stage='profile_draft',profile=p_profile-'portrait',
        contact_approved=p_contact_approved,portrait_choice=p_portrait_choice,download_approved=p_download_approved,
        approved_profile_hash=null,lease_token=null,lease_until=null,updated_at=clock_timestamp() where ingestion_id=p_ingestion_id;
    update public.resume_replacement_drafts set review_hash=public.resume_replacement_review_hash(p_ingestion_id) where ingestion_id=p_ingestion_id;
    return public.read_resume_replacement(p_ingestion_id);
end;
$$;

create function public.approve_resume_replacement_profile(p_ingestion_id uuid,p_expected_revision bigint) returns jsonb
language plpgsql volatile security invoker set search_path = '' as $$
declare d public.resume_replacement_drafts%rowtype;
begin
    lock table public.resume_chunks in share row exclusive mode;
    select * into d from public.resume_replacement_drafts where ingestion_id=p_ingestion_id for update;
    perform public.assert_resume_replacement_fresh(d);
    if d.revision<>p_expected_revision or d.receipt is not null or d.lease_until>clock_timestamp()
       or d.workflow_stage not in ('profile_draft','profile_approved')
       or d.approved_chunk_hash is distinct from public.resume_replacement_chunks_hash(p_ingestion_id)
       or jsonb_typeof(d.profile->'name') is distinct from 'string' or btrim(d.profile->>'name')=''
       or jsonb_typeof(d.profile->'experience') is distinct from 'array'
       or jsonb_typeof(d.profile->'projects') is distinct from 'array' or jsonb_typeof(d.profile->'skills') is distinct from 'array' then
        raise sqlstate 'PT400' using message='Save a complete profile after approving the candidate chunks.';
    end if;
    update public.resume_replacement_drafts set workflow_stage='profile_approved',approved_profile_hash=public.resume_replacement_profile_hash(p_ingestion_id),
        revision=revision+1,updated_at=clock_timestamp() where ingestion_id=p_ingestion_id;
    update public.resume_replacement_drafts set review_hash=public.resume_replacement_review_hash(p_ingestion_id) where ingestion_id=p_ingestion_id;
    return public.read_resume_replacement(p_ingestion_id);
end;
$$;

create or replace function public.claim_resume_replacement(p_ingestion_id uuid,p_revision bigint,p_review_hash text) returns jsonb
language plpgsql volatile security invoker set search_path = '' as $$
declare d public.resume_replacement_drafts%rowtype; token uuid;
begin
    lock table public.resume_chunks in share row exclusive mode;
    select * into d from public.resume_replacement_drafts where ingestion_id=p_ingestion_id for update;
    if not found or p_revision is null or d.revision<>p_revision or d.review_hash is distinct from p_review_hash then
        raise sqlstate 'PT409' using message='The reviewed replacement changed. Reload the draft.';
    end if;
    if d.receipt is not null then return jsonb_build_object('status','published','receipt',public.read_resume_replacement(p_ingestion_id)->'receipt'); end if;
    perform public.assert_resume_replacement_fresh(d);
    if d.workflow_stage<>'profile_approved'
       or d.approved_chunk_hash is distinct from public.resume_replacement_chunks_hash(p_ingestion_id)
       or d.approved_profile_hash is distinct from public.resume_replacement_profile_hash(p_ingestion_id)
       or d.review_hash is distinct from public.resume_replacement_review_hash(p_ingestion_id) then
        raise sqlstate 'PT400' using message='Approve the candidate chunks and profile before publishing.';
    end if;
    if d.lease_until>clock_timestamp() then return jsonb_build_object('status','publishing'); end if;
    token:=gen_random_uuid();
    update public.resume_replacement_drafts set lease_token=token,lease_until=clock_timestamp()+interval '90 seconds',updated_at=clock_timestamp()
      where ingestion_id=p_ingestion_id;
    return jsonb_build_object('status','claimed','leaseToken',token);
end;
$$;

create or replace function public.publish_resume_replacement(p_ingestion_id uuid,p_revision bigint,p_review_hash text,
    p_lease_token uuid,p_embeddings jsonb,p_portrait_path text) returns jsonb
language plpgsql volatile security invoker set search_path = '' as $$
declare d public.resume_replacement_drafts%rowtype; profile jsonb; contents jsonb; count integer; result jsonb;
begin
    lock table public.resume_chunks in share row exclusive mode;
    select * into d from public.resume_replacement_drafts where ingestion_id=p_ingestion_id for update;
    if not found or p_revision is null or d.revision<>p_revision or d.review_hash is distinct from p_review_hash then
        raise sqlstate 'PT409' using message='The reviewed replacement changed. Reload the draft.';
    end if;
    if d.receipt is not null then return public.read_resume_replacement(p_ingestion_id)->'receipt'; end if;
    perform public.assert_resume_replacement_fresh(d);
    if d.workflow_stage<>'profile_approved' or d.approved_chunk_hash is distinct from public.resume_replacement_chunks_hash(p_ingestion_id)
       or d.approved_profile_hash is distinct from public.resume_replacement_profile_hash(p_ingestion_id)
       or p_lease_token is null or d.lease_token is distinct from p_lease_token or d.lease_until is null or d.lease_until<=clock_timestamp()
       or d.review_hash is distinct from public.resume_replacement_review_hash(p_ingestion_id) then
        raise sqlstate 'PT409' using message='Publication ownership or approved content changed. Check replacement status.';
    end if;
    if not exists(select from storage.objects o join public.ingestion_attempts a on o.bucket_id='resumes' and o.name=a.storage_path where a.id=p_ingestion_id) then
        raise sqlstate 'PT400' using message='The candidate PDF is unavailable.';
    end if;
    profile:=d.profile-'portrait'-'contact';
    if jsonb_typeof(profile->'name') is distinct from 'string' or btrim(profile->>'name')=''
       or jsonb_typeof(profile->'experience') is distinct from 'array' or jsonb_typeof(profile->'projects') is distinct from 'array'
       or jsonb_typeof(profile->'skills') is distinct from 'array' then raise sqlstate 'PT400' using message='A complete reviewed profile is required.'; end if;
    if d.contact_approved and d.profile ? 'contact' and d.profile->'contact'<>'{}'::jsonb then profile:=profile||jsonb_build_object('contact',d.profile->'contact'); end if;
    if d.portrait_choice->>'mode'='none' then
        if p_portrait_path is not null then raise sqlstate 'PT400' using message='No portrait was approved.'; end if;
    else
        if p_portrait_path is null or p_portrait_path !~ ('^portraits/'||p_ingestion_id::text||'/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\.jpg$')
           or (d.portrait_choice->>'mode'='upload' and p_portrait_path is distinct from d.portrait_choice->>'path')
           or not exists(select from storage.objects where bucket_id='files' and name=p_portrait_path) then raise sqlstate 'PT400' using message='The reviewed replacement portrait is unavailable.'; end if;
        profile:=profile||jsonb_build_object('portrait',p_portrait_path);
    end if;
    select jsonb_agg(content order by chunk_index) into contents from public.prepared_resume_chunks where ingestion_id=p_ingestion_id;
    count:=public.publish_reviewed_resume(p_ingestion_id,contents,p_embeddings);
    perform public.publish_portfolio_profile(p_ingestion_id,profile);
    perform public.set_resume_download_consent(p_ingestion_id,d.download_approved);
    result:=jsonb_build_object('ingestionId',p_ingestion_id,'revision',d.revision,'reviewHash',d.review_hash,'chunkCount',count,
        'profileStatus','published','downloadApproved',d.download_approved,'isCurrent',true);
    update public.resume_replacement_drafts set receipt=result,workflow_stage='published',lease_token=null,lease_until=null,updated_at=clock_timestamp()
        where ingestion_id=p_ingestion_id;
    return result;
end;
$$;

do $$
declare f regprocedure;
begin
    revoke all on function public.save_resume_replacement(uuid,bigint,jsonb,jsonb,boolean,jsonb,boolean) from public,anon,authenticated,service_role;
    for f in select oid::regprocedure from pg_proc where pronamespace='public'::regnamespace and proname in (
        'resume_replacement_chunks_hash','resume_replacement_profile_hash','resume_replacement_review_hash','read_resume_replacement',
        'initialize_resume_replacement','save_resume_replacement_chunks','approve_resume_replacement_chunks',
        'save_resume_replacement_profile','approve_resume_replacement_profile','claim_resume_replacement','publish_resume_replacement'
    ) loop
        execute format('revoke all on function %s from public,anon,authenticated,service_role',f);
        execute format('grant execute on function %s to service_role',f);
    end loop;
end;
$$;
