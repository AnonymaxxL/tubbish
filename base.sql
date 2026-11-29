-- Liste des fichiers de Tubbish (les fichiers eux-mêmes sont chez Backblaze)
create table public.files (
  id          uuid primary key default gen_random_uuid(),
  owner       uuid not null references auth.users (id) on delete cascade,
  name        text not null check (char_length(name) between 1 and 255),
  size        bigint not null check (size between 1 and 2147483648), -- 2 Go maximum
  mime        text not null default 'application/octet-stream',
  storage_key text not null unique,          -- emplacement chez Backblaze
  share_token uuid unique,                   -- rempli quand un lien est créé
  uploaded    boolean not null default false,
  created_at  timestamptz not null default now(),
  expires_at  timestamptz not null default now() + interval '7 days'
);

create index files_owner_index on public.files (owner);

-- Sécurité : chacun lit uniquement ses propres fichiers
alter table public.files enable row level security;

revoke all on public.files from anon, authenticated;
grant select on public.files to authenticated;
-- Seul le serveur pourra ajouter, modifier ou supprimer
grant select, insert, update, delete on public.files to service_role;

create policy "Lire ses fichiers" on public.files
  for select to authenticated
  using ((select auth.uid()) = owner and expires_at > now());
