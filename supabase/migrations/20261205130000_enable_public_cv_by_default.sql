alter table public.ingestion_attempts
    alter column public_download_approved set default true;

update public.ingestion_attempts as attempt
set public_download_approved = true
where attempt.id = (
    select distinct chunk.ingestion_id
    from public.resume_chunks as chunk
)
  and attempt.status = 'published'
  and attempt.reviewed_content_hash is not null
  and attempt.public_download_approved is false;
