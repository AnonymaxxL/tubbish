-- Textes et liens envoyés entre ses appareils (peut être relancé sans risque)
create table if not exists public.texts (
  id          uuid primary key default gen_random_uuid(),
  owner       uuid not null references auth.users (id) on delete cascade,
  body        text not null check (char_length(body) between 1 and 5000),
  from_device uuid references public.devices (id) on delete set null,
  to_device   uuid references public.devices (id) on delete cascade,
  created_at  timestamptz not null default now(),
  expires_at  timestamptz not null default now() + interval '7 days'
);

create index if not exists texts_owner_index on public.texts (owner, created_at desc);

alter table public.texts enable row level security;

revoke all on public.texts from anon, authenticated;
grant select on public.texts to authenticated;
grant select, insert, update, delete on public.texts to service_role;

drop policy if exists "Lire ses textes" on public.texts;
create policy "Lire ses textes" on public.texts
  for select to authenticated
  using ((select auth.uid()) = owner);
