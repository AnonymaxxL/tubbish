-- Dossiers : ranger ses fichiers
create table public.folders (
  id         uuid primary key default gen_random_uuid(),
  owner      uuid not null references auth.users (id) on delete cascade,
  name       text not null check (char_length(name) between 1 and 40),
  created_at timestamptz not null default now()
);

create index folders_owner_index on public.folders (owner);

alter table public.folders enable row level security;

revoke all on public.folders from anon, authenticated;
grant select on public.folders to authenticated;
grant select, insert, update, delete on public.folders to service_role;

create policy "Lire ses dossiers" on public.folders
  for select to authenticated
  using ((select auth.uid()) = owner);

-- Le dossier d'un fichier ; si le dossier est supprimé, le fichier est conservé
alter table public.files
  add column folder_id uuid references public.folders (id) on delete set null;
