-- Options des liens de partage : durée, limite de téléchargements, mot de passe
-- À coller dans Supabase > SQL Editor > New query (peut être relancé sans risque)
alter table public.files add column if not exists share_expires_at timestamptz;
alter table public.files add column if not exists share_max_downloads integer;
alter table public.files add column if not exists share_downloads integer not null default 0;
alter table public.files add column if not exists share_protected boolean not null default false;
alter table public.files add column if not exists share_password text;

-- Le mot de passe (déjà brouillé par le serveur) ne se lit jamais depuis le navigateur
revoke select on public.files from authenticated;
grant select (id, owner, name, size, mime, storage_key, share_token, uploaded, created_at, expires_at,
              from_device, to_device, folder_id,
              share_expires_at, share_max_downloads, share_downloads, share_protected)
  on public.files to authenticated;
