-- Appareils : chaque navigateur ou téléphone connecté à un compte
create table public.devices (
  id         uuid primary key default gen_random_uuid(),
  owner      uuid not null references auth.users (id) on delete cascade,
  name       text not null check (char_length(name) between 1 and 40),
  created_at timestamptz not null default now(),
  last_seen  timestamptz not null default now()
);

create index devices_owner_index on public.devices (owner);

alter table public.devices enable row level security;

revoke all on public.devices from anon, authenticated;
grant select on public.devices to authenticated;
grant select, insert, update, delete on public.devices to service_role;

create policy "Lire ses appareils" on public.devices
  for select to authenticated
  using ((select auth.uid()) = owner);

-- Qui a envoyé le fichier, et pour quel appareil
alter table public.files
  add column from_device uuid references public.devices (id) on delete set null,
  add column to_device   uuid references public.devices (id) on delete set null;
