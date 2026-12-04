-- Notifications du téléphone : clés du serveur et appareils abonnés
create table public.push_keys (
  id          int primary key check (id = 1),
  public_key  text not null,
  private_key text not null
);

create table public.push_subscriptions (
  id         uuid primary key default gen_random_uuid(),
  owner      uuid not null references auth.users (id) on delete cascade,
  device     uuid references public.devices (id) on delete cascade,
  endpoint   text not null unique,
  p256dh     text not null,
  auth       text not null,
  created_at timestamptz not null default now()
);

create index push_subscriptions_owner_index on public.push_subscriptions (owner);

-- Réservé au serveur : personne d'autre ne lit ces tables
alter table public.push_keys enable row level security;
alter table public.push_subscriptions enable row level security;

revoke all on public.push_keys from anon, authenticated;
revoke all on public.push_subscriptions from anon, authenticated;
grant select, insert on public.push_keys to service_role;
grant select, insert, update, delete on public.push_subscriptions to service_role;
