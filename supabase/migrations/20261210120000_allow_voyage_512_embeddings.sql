alter table public.ai_embedding_configurations
  drop constraint if exists ai_embedding_configurations_dimensions_check,
  drop constraint if exists ai_embedding_configurations_check;

alter table public.ai_embedding_configurations
  add constraint ai_embedding_configurations_dimensions_check check (dimensions in (512,768,1024,1536)),
  add constraint ai_embedding_configurations_check check (
    (provider='google' and model='gemini-embedding-001' and dimensions in (768,1536))
    or (provider='openai' and model in ('text-embedding-3-small','text-embedding-3-large') and dimensions in (768,1536))
    or (provider='voyage' and model='voyage-4-lite' and dimensions in (512,1024))
  );

insert into public.ai_embedding_configurations(provider,model,dimensions)
values ('voyage','voyage-4-lite',512)
on conflict(provider,model,dimensions) do nothing;
