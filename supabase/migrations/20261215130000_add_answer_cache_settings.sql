create table public.answer_cache_settings (
  id boolean primary key default true check (id),
  enabled boolean not null default true
);
alter table public.answer_cache_settings enable row level security;
revoke all on public.answer_cache_settings from public, anon, authenticated, service_role;
grant select, insert, update on public.answer_cache_settings to service_role;
insert into public.answer_cache_settings (id, enabled) values (true, true);
