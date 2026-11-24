\set ON_ERROR_STOP on
begin;
do $$
declare first_result jsonb; second_result jsonb;
begin
    if has_table_privilege('anon','public.provider_budget_settings','SELECT')
       or has_table_privilege('authenticated','public.provider_budget_settings','SELECT')
       or not has_table_privilege('service_role','public.provider_budget_settings','SELECT') then
        raise exception 'Provider budget settings must be service-role-only';
    end if;

    insert into public.provider_budget_settings(model,requests_per_minute,requests_per_day)
    values('configured-budget-test',1,5);
    first_result := public.admit_provider_request('configured-budget-test',10,20);
    second_result := public.admit_provider_request('configured-budget-test',10,20);
    if first_result->>'allowed' <> 'true' or second_result->>'allowed' <> 'false' then
        raise exception 'Saved provider budgets did not override environment fallback limits: %, %',first_result,second_result;
    end if;

    first_result := public.admit_provider_request('environment-budget-test',1,5);
    second_result := public.admit_provider_request('environment-budget-test',1,5);
    if first_result->>'allowed' <> 'true' or second_result->>'allowed' <> 'false' then
        raise exception 'Environment fallback limits were not applied when no setting was saved: %, %',first_result,second_result;
    end if;
end;
$$;
rollback;
