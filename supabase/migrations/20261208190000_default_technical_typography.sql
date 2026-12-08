alter table public.site_typography_settings
    drop constraint site_typography_settings_preset_check;

update public.site_typography_settings
set preset = 'technical'
where preset = 'modern';

alter table public.site_typography_settings
    alter column preset set default 'technical',
    add constraint site_typography_settings_preset_check
        check (preset in ('technical', 'editorial'));
