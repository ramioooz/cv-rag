create extension if not exists vector with schema extensions;

create table public.ingestion_attempts (
    id uuid primary key default gen_random_uuid(),
    filename text not null,
    status text not null default 'processing'
        check (status in ('processing', 'prepared', 'published', 'failed')),
    chunk_count integer not null default 0 check (chunk_count >= 0),
    error_summary text,
    created_at timestamptz not null default now(),
    finished_at timestamptz,
    published_at timestamptz
);

create table public.prepared_resume_chunks (
    ingestion_id uuid not null
        references public.ingestion_attempts (id) on delete cascade,
    chunk_index integer not null check (chunk_index >= 0),
    content text not null check (btrim(content) <> ''),
    metadata jsonb not null default '{}'::jsonb,
    embedding extensions.vector(768) not null,
    primary key (ingestion_id, chunk_index)
);

create table public.resume_chunks (
    id uuid primary key default gen_random_uuid(),
    ingestion_id uuid not null references public.ingestion_attempts (id),
    chunk_index integer not null check (chunk_index >= 0),
    content text not null check (btrim(content) <> ''),
    metadata jsonb not null default '{}'::jsonb,
    embedding extensions.vector(768) not null,
    unique (ingestion_id, chunk_index)
);

create table public.rate_limits (
    id uuid primary key default gen_random_uuid(),
    ip_hash text not null check (btrim(ip_hash) <> ''),
    created_at timestamptz not null default now()
);

create index rate_limits_ip_hash_created_at_idx
    on public.rate_limits (ip_hash, created_at);

create index rate_limits_created_at_idx
    on public.rate_limits (created_at);

alter table public.ingestion_attempts enable row level security;
alter table public.prepared_resume_chunks enable row level security;
alter table public.resume_chunks enable row level security;
alter table public.rate_limits enable row level security;

revoke all privileges on table
    public.ingestion_attempts,
    public.prepared_resume_chunks,
    public.resume_chunks,
    public.rate_limits
from public, anon, authenticated, service_role;

grant select, insert, update, delete on table
    public.ingestion_attempts,
    public.prepared_resume_chunks,
    public.resume_chunks,
    public.rate_limits
to service_role;
