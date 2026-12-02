-- =====================================================================
--  EvolutionT — configuração do Supabase
--  Cole TUDO no Supabase: SQL Editor > New query > Run.
--  Pode rodar mais de uma vez sem problema.
-- =====================================================================

-- 1) Tabela com a lista do que foi enviado (arquivos e textos)
create table if not exists public.itens (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  tipo       text not null check (tipo in ('arquivo', 'texto')),
  nome       text,          -- nome original do arquivo
  caminho    text,          -- caminho no Storage
  tamanho    bigint,        -- bytes
  conteudo   text,          -- texto (quando tipo = 'texto')
  criado_em  timestamptz not null default now()
);

create index if not exists itens_user_criado_idx on public.itens (user_id, criado_em desc);

alter table public.itens enable row level security;

drop policy if exists "itens_dono_select" on public.itens;
drop policy if exists "itens_dono_insert" on public.itens;
drop policy if exists "itens_dono_delete" on public.itens;

create policy "itens_dono_select" on public.itens
  for select to authenticated using (user_id = auth.uid());
create policy "itens_dono_insert" on public.itens
  for insert to authenticated with check (user_id = auth.uid());
create policy "itens_dono_delete" on public.itens
  for delete to authenticated using (user_id = auth.uid());

-- 2) Tempo real: o outro computador vê o item novo na hora
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'itens'
  ) then
    alter publication supabase_realtime add table public.itens;
  end if;
end $$;

-- 3) Bucket privado para os arquivos
insert into storage.buckets (id, name, public)
values ('transferencias', 'transferencias', false)
on conflict (id) do nothing;

-- Cada usuário só mexe na própria pasta (<id do usuário>/arquivo)
drop policy if exists "transferencias_select" on storage.objects;
drop policy if exists "transferencias_insert" on storage.objects;
drop policy if exists "transferencias_delete" on storage.objects;

create policy "transferencias_select" on storage.objects
  for select to authenticated
  using (bucket_id = 'transferencias' and (storage.foldername(name))[1] = auth.uid()::text);

create policy "transferencias_insert" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'transferencias' and (storage.foldername(name))[1] = auth.uid()::text);

create policy "transferencias_delete" on storage.objects
  for delete to authenticated
  using (bucket_id = 'transferencias' and (storage.foldername(name))[1] = auth.uid()::text);
