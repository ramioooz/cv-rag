create or replace function public.set_active_portfolio_contact_settings(
    p_ingestion_id uuid,
    p_contact jsonb,
    p_visible boolean
)
returns void
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
    current_profile jsonb;
    redaction_enabled boolean;
begin
    lock table public.resume_chunks in share row exclusive mode;
    if p_visible is null or jsonb_typeof(p_contact) is distinct from 'object'
       or exists (select from jsonb_object_keys(p_contact) as keys(field) where field not in ('email', 'phone', 'url', 'location'))
       or exists (select from jsonb_each(p_contact) as fields(field, value) where jsonb_typeof(value) is distinct from 'string') then
        raise sqlstate 'PT400' using message = 'Enter valid contact details and choose whether they may be shown publicly.';
    end if;

    select active_redaction_enabled into redaction_enabled
    from public.ai_pii_settings where singleton;
    if coalesce(redaction_enabled, true) then
        raise sqlstate 'PT400' using message = 'Public contact settings are disabled while PII redaction is active.';
    end if;
    if p_ingestion_id is null or p_ingestion_id is distinct from
        (public.read_active_portfolio_profile()->>'activeResumeId')::uuid then
        raise sqlstate 'PT409' using message = 'The active profile changed. Refresh and try again.';
    end if;

    select profile into current_profile
    from public.portfolio_profiles
    where ingestion_id = p_ingestion_id
    for update;
    if not found then
        raise sqlstate 'PT409' using message = 'Publish a profile before editing public contact settings.';
    end if;

    update public.portfolio_profiles
    set profile = case
            when p_contact = '{}'::jsonb then current_profile - 'contact'
            else jsonb_set(current_profile, '{contact}', p_contact, true)
        end,
        contact_visible = p_visible
    where ingestion_id = p_ingestion_id;
end;
$$;

revoke all on function public.set_active_portfolio_contact_settings(uuid, jsonb, boolean)
from public, anon, authenticated, service_role;
grant execute on function public.set_active_portfolio_contact_settings(uuid, jsonb, boolean)
to service_role;
