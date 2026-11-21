create table public.resume_replacement_drafts (
    ingestion_id uuid primary key references public.ingestion_attempts(id) on delete cascade,
    expected_active_ingestion_id uuid,
    live_fingerprint text not null,
    revision bigint not null default 0 check (revision >= 0),
    profile jsonb not null check (jsonb_typeof(profile) = 'object' and octet_length(profile::text) <= 65536),
    contact_approved boolean not null default false,
    portrait_choice jsonb not null default '{"mode":"none"}',
    source_portrait text,
    download_approved boolean not null default false,
    review_hash text not null default repeat('0',64),
    lease_token uuid,
    lease_until timestamptz,
    receipt jsonb,
    updated_at timestamptz not null default now()
);
alter table public.resume_replacement_drafts enable row level security;
revoke all on public.resume_replacement_drafts from public,anon,authenticated,service_role;
grant select,insert,update on public.resume_replacement_drafts to service_role;

create function public.read_active_portfolio_release() returns jsonb
language sql stable security invoker set search_path = '' as $$
    select jsonb_build_object('state',public.read_active_portfolio_profile(),'download',public.read_active_resume_download());
$$;

create function public.resume_replacement_live_fingerprint() returns text
language sql stable security invoker set search_path = '' as $$
    select encode(sha256(convert_to(public.read_active_portfolio_release()::text,'UTF8')),'hex');
$$;

create function public.resume_replacement_review_hash(p_ingestion_id uuid) returns text
language sql stable security invoker set search_path = '' as $$
    select encode(sha256(convert_to(jsonb_build_object(
        'id',d.ingestion_id,'revision',d.revision,'live',d.live_fingerprint,
        'contents',(select jsonb_agg(c.content order by c.chunk_index) from public.prepared_resume_chunks c where c.ingestion_id=d.ingestion_id),
        'profile',d.profile,'contact',d.contact_approved,'portrait',d.portrait_choice,
        'sourcePortrait',d.source_portrait,'download',d.download_approved
    )::text,'UTF8')),'hex') from public.resume_replacement_drafts d where d.ingestion_id=p_ingestion_id;
$$;

create function public.assert_resume_replacement_fresh(p_draft public.resume_replacement_drafts) returns void
language plpgsql stable security invoker set search_path = '' as $$
begin
    if p_draft.ingestion_id is null or p_draft.live_fingerprint is distinct from public.resume_replacement_live_fingerprint()
       or not exists(select from public.ingestion_attempts a where a.id=p_draft.ingestion_id and a.status='prepared'
           and a.redacted_preview and a.expected_active_ingestion_id is not distinct from p_draft.expected_active_ingestion_id) then
        raise sqlstate 'PT409' using message='The live portfolio changed or the draft is unavailable. Prepare the PDF again.';
    end if;
end;
$$;

create function public.read_resume_replacement(p_ingestion_id uuid) returns jsonb
language plpgsql stable security invoker set search_path = '' as $$
declare d public.resume_replacement_drafts%rowtype; current_id uuid;
begin
    select * into d from public.resume_replacement_drafts where ingestion_id=p_ingestion_id;
    if not found then raise sqlstate 'PT404' using message='Replacement draft not found.'; end if;
    current_id := (public.read_active_portfolio_profile()->>'activeResumeId')::uuid;
    return jsonb_build_object(
        'ingestionId',d.ingestion_id,'filename',(select filename from public.ingestion_attempts where id=d.ingestion_id),
        'expectedActiveIngestionId',d.expected_active_ingestion_id,'revision',d.revision,'reviewHash',d.review_hash,
        'profile',d.profile,'contactApproved',d.contact_approved,'portraitChoice',d.portrait_choice,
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

create function public.initialize_resume_replacement(p_ingestion_id uuid) returns jsonb
language plpgsql volatile security invoker set search_path = '' as $$
declare a public.ingestion_attempts%rowtype; live jsonb; current_id uuid; profile jsonb; portrait text;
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
    profile := coalesce(nullif(live->'profile','null'::jsonb),'{"experience":[],"projects":[],"skills":[]}'::jsonb);
    portrait := profile->>'portrait';
    insert into public.resume_replacement_drafts(ingestion_id,expected_active_ingestion_id,live_fingerprint,profile,
        contact_approved,portrait_choice,source_portrait)
    values(p_ingestion_id,current_id,public.resume_replacement_live_fingerprint(),profile-'portrait',
        coalesce(profile->'contact'<>'{}'::jsonb and profile->'contact'<>'null'::jsonb,false),
        jsonb_build_object('mode',case when portrait is null then 'none' else 'keep' end),portrait);
    update public.resume_replacement_drafts set review_hash=public.resume_replacement_review_hash(p_ingestion_id) where ingestion_id=p_ingestion_id;
    return public.read_resume_replacement(p_ingestion_id);
end;
$$;

create function public.save_resume_replacement(p_ingestion_id uuid,p_expected_revision bigint,p_contents jsonb,
    p_profile jsonb,p_contact_approved boolean,p_portrait_choice jsonb,p_download_approved boolean) returns jsonb
language plpgsql volatile security invoker set search_path = '' as $$
declare d public.resume_replacement_drafts%rowtype; mode text; path text;
begin
    lock table public.resume_chunks in share row exclusive mode;
    select * into d from public.resume_replacement_drafts where ingestion_id=p_ingestion_id for update;
    perform public.assert_resume_replacement_fresh(d);
    if p_expected_revision is null or d.revision<>p_expected_revision or d.receipt is not null or d.lease_until>clock_timestamp() then
        raise sqlstate 'PT409' using message='The replacement changed or is publishing. Reload the review.';
    end if;
    if jsonb_typeof(p_contents) is distinct from 'array' or jsonb_typeof(p_profile) is distinct from 'object'
       or octet_length(p_profile::text)>65536 or p_contact_approved is null or p_download_approved is null
       or jsonb_typeof(p_portrait_choice) is distinct from 'object' then
        raise sqlstate 'PT400' using message='Invalid replacement review.';
    end if;
    if jsonb_array_length(p_contents)<>(select chunk_count from public.ingestion_attempts where id=p_ingestion_id)
       or exists(select from jsonb_array_elements(p_contents) c where jsonb_typeof(c)<>'string' or btrim(c#>>'{}')='' or length(c#>>'{}')>16384) then
        raise sqlstate 'PT400' using message='Reviewed chunks do not match the candidate.';
    end if;
    mode := p_portrait_choice->>'mode'; path := p_portrait_choice->>'path';
    if mode is null or mode not in ('none','keep','upload')
       or (mode='keep' and d.source_portrait is null)
       or exists(select from jsonb_object_keys(p_portrait_choice) k where k not in ('mode','path'))
       or (mode<>'upload' and p_portrait_choice ? 'path')
       or (mode='upload' and (path is null or path !~ ('^portraits/'||p_ingestion_id::text||'/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\.jpg$')
           or not exists(select from storage.objects where bucket_id='files' and name=path))) then
        raise sqlstate 'PT400' using message='Choose a permitted replacement portrait.';
    end if;
    update public.prepared_resume_chunks c set content=v.value
        from jsonb_array_elements_text(p_contents) with ordinality v(value,n)
        where c.ingestion_id=p_ingestion_id and c.chunk_index=v.n-1;
    update public.resume_replacement_drafts set revision=revision+1,profile=p_profile-'portrait',contact_approved=p_contact_approved,
        portrait_choice=p_portrait_choice,download_approved=p_download_approved,lease_token=null,lease_until=null,updated_at=clock_timestamp()
        where ingestion_id=p_ingestion_id;
    update public.resume_replacement_drafts set review_hash=public.resume_replacement_review_hash(p_ingestion_id) where ingestion_id=p_ingestion_id;
    return public.read_resume_replacement(p_ingestion_id);
end;
$$;

create function public.claim_resume_replacement(p_ingestion_id uuid,p_revision bigint,p_review_hash text) returns jsonb
language plpgsql volatile security invoker set search_path = '' as $$
declare d public.resume_replacement_drafts%rowtype; token uuid;
begin
    lock table public.resume_chunks in share row exclusive mode;
    select * into d from public.resume_replacement_drafts where ingestion_id=p_ingestion_id for update;
    if not found or p_revision is null or d.revision<>p_revision or d.review_hash is distinct from p_review_hash then
        raise sqlstate 'PT409' using message='The reviewed replacement changed. Reload the draft.';
    end if;
    if d.receipt is not null then
        return jsonb_build_object('status','published','receipt',public.read_resume_replacement(p_ingestion_id)->'receipt');
    end if;
    perform public.assert_resume_replacement_fresh(d);
    if d.revision<1 or jsonb_typeof(d.profile->'name') is distinct from 'string' or btrim(d.profile->>'name')=''
       or jsonb_typeof(d.profile->'experience') is distinct from 'array'
       or jsonb_typeof(d.profile->'projects') is distinct from 'array' or jsonb_typeof(d.profile->'skills') is distinct from 'array' then
        raise sqlstate 'PT400' using message='Save and review a complete profile before publishing.';
    end if;
    if d.lease_until>clock_timestamp() then return jsonb_build_object('status','publishing'); end if;
    token := gen_random_uuid();
    update public.resume_replacement_drafts set lease_token=token,lease_until=clock_timestamp()+interval '90 seconds',updated_at=clock_timestamp()
        where ingestion_id=p_ingestion_id;
    return jsonb_build_object('status','claimed','leaseToken',token);
end;
$$;

create function public.release_resume_replacement_claim(p_ingestion_id uuid,p_lease_token uuid,p_error_summary text) returns boolean
language plpgsql volatile security invoker set search_path = '' as $$
begin
    update public.resume_replacement_drafts set lease_token=null,lease_until=null,updated_at=clock_timestamp()
        where ingestion_id=p_ingestion_id and lease_token=p_lease_token and receipt is null;
    if not found then return false; end if;
    perform public.record_resume_ingestion_failure(p_ingestion_id,'publication',left(coalesce(p_error_summary,'Replacement publication failed.'),240));
    return true;
end;
$$;

create function public.publish_resume_replacement(p_ingestion_id uuid,p_revision bigint,p_review_hash text,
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
    if p_lease_token is null or d.lease_token is distinct from p_lease_token or d.lease_until is null or d.lease_until<=clock_timestamp()
       or d.review_hash is distinct from public.resume_replacement_review_hash(p_ingestion_id) then
        raise sqlstate 'PT409' using message='Publication ownership or reviewed content changed. Check replacement status.';
    end if;
    if not exists(select from storage.objects o join public.ingestion_attempts a on o.bucket_id='resumes' and o.name=a.storage_path where a.id=p_ingestion_id) then
        raise sqlstate 'PT400' using message='The candidate PDF is unavailable.';
    end if;
    profile := d.profile-'portrait'-'contact';
    if jsonb_typeof(profile->'name') is distinct from 'string' or btrim(profile->>'name')=''
       or jsonb_typeof(profile->'experience') is distinct from 'array' or jsonb_typeof(profile->'projects') is distinct from 'array'
       or jsonb_typeof(profile->'skills') is distinct from 'array' then
        raise sqlstate 'PT400' using message='A complete reviewed profile is required.';
    end if;
    if d.contact_approved and d.profile ? 'contact' and d.profile->'contact'<>'{}'::jsonb then
        profile := profile||jsonb_build_object('contact',d.profile->'contact');
    end if;
    if d.portrait_choice->>'mode'='none' then
        if p_portrait_path is not null then raise sqlstate 'PT400' using message='No portrait was approved.'; end if;
    else
        if p_portrait_path is null or p_portrait_path !~ ('^portraits/'||p_ingestion_id::text||'/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\.jpg$')
           or (d.portrait_choice->>'mode'='upload' and p_portrait_path is distinct from d.portrait_choice->>'path')
           or not exists(select from storage.objects where bucket_id='files' and name=p_portrait_path) then
            raise sqlstate 'PT400' using message='The reviewed replacement portrait is unavailable.';
        end if;
        profile := profile||jsonb_build_object('portrait',p_portrait_path);
    end if;
    select jsonb_agg(content order by chunk_index) into contents from public.prepared_resume_chunks where ingestion_id=p_ingestion_id;
    count := public.publish_reviewed_resume(p_ingestion_id,contents,p_embeddings);
    perform public.publish_portfolio_profile(p_ingestion_id,profile);
    perform public.set_resume_download_consent(p_ingestion_id,d.download_approved);
    result := jsonb_build_object('ingestionId',p_ingestion_id,'revision',d.revision,'reviewHash',d.review_hash,
        'chunkCount',count,'profileStatus','published','downloadApproved',d.download_approved,'isCurrent',true);
    update public.resume_replacement_drafts set receipt=result,lease_token=null,lease_until=null,updated_at=clock_timestamp()
        where ingestion_id=p_ingestion_id;
    return result;
end;
$$;

do $$
declare f regprocedure;
begin
    for f in select oid::regprocedure from pg_proc where pronamespace='public'::regnamespace and proname in (
        'read_active_portfolio_release','resume_replacement_live_fingerprint','resume_replacement_review_hash',
        'assert_resume_replacement_fresh','read_resume_replacement','initialize_resume_replacement','save_resume_replacement',
        'claim_resume_replacement','release_resume_replacement_claim','publish_resume_replacement'
    ) loop
        execute format('revoke all on function %s from public,anon,authenticated,service_role',f);
        execute format('grant execute on function %s to service_role',f);
    end loop;
end;
$$;
