create or replace function public.delete_saved_ai_provider_keys()
returns boolean language plpgsql volatile security definer set search_path = '' as $$
declare
    lock_key text;
    secret_ref uuid;
begin
    for lock_key in
        select key_name from (values
            ('provider-secret:google'),
            ('provider-secret:openai'),
            ('provider-secret:anthropic'),
            ('embedding-secret:google'),
            ('embedding-secret:openai')
        ) as keys(key_name) order by key_name
    loop
        perform pg_advisory_xact_lock(hashtextextended(lock_key, 0));
    end loop;

    for secret_ref in
        select secret_id from public.ai_provider_secret_refs
        union
        select secret_id from public.ai_embedding_secret_refs
    loop
        delete from vault.secrets where id = secret_ref;
    end loop;

    delete from public.ai_provider_secret_refs where provider in ('google', 'openai', 'anthropic');
    delete from public.ai_embedding_secret_refs where provider in ('google', 'openai');
    delete from public.admin_provider_test_readiness where test_kind in ('chat', 'embedding');
    return true;
end;
$$;

revoke all on function public.delete_saved_ai_provider_keys() from public, anon, authenticated, service_role;
grant execute on function public.delete_saved_ai_provider_keys() to service_role;
