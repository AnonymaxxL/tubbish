-- Langue des notifications (français ou anglais), à lancer une fois dans Supabase > SQL Editor
alter table public.push_subscriptions add column if not exists lang text not null default 'fr';
