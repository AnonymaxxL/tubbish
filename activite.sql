-- Historique d'activité : ce qui s'est passé sur ton compte (gardé 90 jours)
-- À coller dans Supabase > SQL Editor > New query (peut être relancé sans risque)
create table if not exists public.events (
  id         uuid primary key default gen_random_uuid(),
  owner      uuid not null references auth.users (id) on delete cascade,
  kind       text not null check (kind in ('envoi', 'partage', 'telechargement', 'depot', 'texte')),
  name       text check (char_length(name) <= 255),
  size       bigint,
  detail     text check (char_length(detail) <= 80),
  created_at timestamptz not null default now()
);

create index if not exists events_owner_index on public.events (owner, created_at desc);

alter table public.events enable row level security;

-- Seul le serveur lit et écrit cette table
revoke all on public.events from anon, authenticated;
grant select, insert, update, delete on public.events to service_role;
