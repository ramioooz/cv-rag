create table public.site_typography_settings (
    id boolean primary key default true check (id),
    preset text not null default 'modern' check (preset in ('modern', 'technical', 'editorial'))
);
alter table public.site_typography_settings enable row level security;
revoke all on public.site_typography_settings from public, anon, authenticated, service_role;
grant select, insert, update on public.site_typography_settings to service_role;
insert into public.site_typography_settings (id, preset) values (true, 'modern');
