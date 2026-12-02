-- Mind Palace: category management and article pitch workflow.
-- Safe additive update for an already-deployed initial schema.

grant select on public.categories to anon, authenticated;
grant insert, update, delete on public.categories to authenticated;
alter table public.categories enable row level security;
drop policy if exists "Editors manage categories" on public.categories;
drop policy if exists "Editors insert categories" on public.categories;
drop policy if exists "Editors update categories" on public.categories;
drop policy if exists "Editors delete categories" on public.categories;
create policy "Editors insert categories" on public.categories for insert to authenticated
with check ((select private.is_editor()));
create policy "Editors update categories" on public.categories for update to authenticated
using ((select private.is_editor())) with check ((select private.is_editor()));
create policy "Editors delete categories" on public.categories for delete to authenticated
using ((select private.is_editor()));

create table if not exists public.article_pitches (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 2 and 120),
  email text not null,
  title text not null check (char_length(title) between 5 and 180),
  category_id uuid not null references public.categories(id) on delete restrict,
  pitch text not null check (char_length(pitch) between 20 and 5000),
  status text not null default 'pending' check (status in ('pending','accepted','rejected')) ,
  reviewed_by uuid references public.profiles(id),
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists article_pitches_status_created_idx on public.article_pitches(status, created_at);
alter table public.article_pitches enable row level security;
grant insert on public.article_pitches to anon, authenticated;
grant select, update on public.article_pitches to authenticated;
drop policy if exists "Anyone can submit an article pitch" on public.article_pitches;
drop policy if exists "Editors read article pitches" on public.article_pitches;
drop policy if exists "Editors review article pitches" on public.article_pitches;
create policy "Anyone can submit an article pitch" on public.article_pitches for insert to anon, authenticated
with check (status = 'pending' and reviewed_by is null and reviewed_at is null);
create policy "Editors read article pitches" on public.article_pitches for select to authenticated
using ((select private.is_editor()));
create policy "Editors review article pitches" on public.article_pitches for update to authenticated
using ((select private.is_editor())) with check ((select private.is_editor()));
