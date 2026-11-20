alter table public.ingestion_attempts
    add column public_download_approved boolean not null default false;

create function public.read_active_resume_download()
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
    select jsonb_build_object(
        'activeResumeId', a.id,
        'filename', a.filename,
        'storagePath', a.storage_path,
        'approved', a.public_download_approved
    )
    from public.ingestion_attempts as a
    where a.id = (
        select distinct c.ingestion_id from public.resume_chunks as c
    )
      and a.status = 'published'
      and a.reviewed_content_hash is not null;
$$;

create function public.set_resume_download_consent(p_ingestion_id uuid, p_approved boolean)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
    lock table public.resume_chunks in share row exclusive mode;

    if p_ingestion_id is null or p_ingestion_id is distinct from
        (public.read_active_resume_download()->>'activeResumeId')::uuid then
        raise sqlstate 'PT409' using message = 'The active resume changed. Review download approval again.';
    end if;

    if p_approved is null then
        raise sqlstate 'PT400' using message = 'Choose whether to allow public downloads.';
    end if;

    update public.ingestion_attempts
    set public_download_approved = p_approved
    where id = p_ingestion_id;
end;
$$;

revoke all on function public.read_active_resume_download(),
    public.set_resume_download_consent(uuid, boolean)
from public, anon, authenticated, service_role;
grant execute on function public.read_active_resume_download(),
    public.set_resume_download_consent(uuid, boolean)
to service_role;
