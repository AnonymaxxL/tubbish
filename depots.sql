-- Dépôt public : un lien où n'importe qui peut t'envoyer des fichiers sans compte
-- À coller dans Supabase > SQL Editor > New query (peut être relancé sans risque)
create table if not exists public.drops (
  id          uuid primary key default gen_random_uuid(),
  owner       uuid not null unique references auth.users (id) on delete cascade,
  token       uuid not null unique default gen_random_uuid(),
  title       text not null default '' check (char_length(title) <= 60),
  active      boolean not null default true,
  max_file_mb integer not null default 100 check (max_file_mb between 1 and 500),
  expires_at  timestamptz,
  created_at  timestamptz not null default now()
);

alter table public.drops enable row level security;

-- Seul le serveur lit et écrit cette table
revoke all on public.drops from anon, authenticated;
grant select, insert, update, delete on public.drops to service_role;

alter table public.files add column if not exists drop_id uuid references public.drops (id) on delete set null;
alter table public.files add column if not exists sender_name text check (char_length(sender_name) <= 40);

grant select (drop_id, sender_name) on public.files to authenticated;
