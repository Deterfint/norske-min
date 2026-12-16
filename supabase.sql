-- Norske min : synchronisation Mac ↔ iPhone.
-- À coller dans Supabase > SQL Editor (projet des menus), puis "Run".
create table if not exists public.norske (
  owner text not null,          -- clé de synchronisation secrète (générée par l'app Mac)
  kind text not null,           -- deck | card | event | meta | voice
  id text not null,
  data jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (owner, kind, id)
);

alter table public.norske enable row level security;

-- Chaque appareil envoie sa clé dans l'en-tête x-norske :
-- il ne voit et ne modifie que ses propres lignes.
drop policy if exists "proprietaire" on public.norske;
create policy "proprietaire" on public.norske
  for all to anon
  using (owner = current_setting('request.headers', true)::json->>'x-norske')
  with check (owner = current_setting('request.headers', true)::json->>'x-norske');

grant select, insert, update, delete on public.norske to anon;
