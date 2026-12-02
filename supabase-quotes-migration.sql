-- Mind Palace: dynamic quote library (safe additive migration).
-- Run only if public.quotes does not already exist.

create table if not exists public.quotes (
  id uuid primary key default gen_random_uuid(),
  text text not null check (char_length(text) between 10 and 500),
  attribution text not null check (char_length(attribution) between 1 and 120),
  source text,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

alter table public.quotes enable row level security;
grant select on public.quotes to anon, authenticated;
grant insert, update, delete on public.quotes to authenticated;

drop policy if exists "Active quotes are public" on public.quotes;
drop policy if exists "Editors manage quotes" on public.quotes;
drop policy if exists "Editors insert quotes" on public.quotes;
drop policy if exists "Editors update quotes" on public.quotes;
drop policy if exists "Editors delete quotes" on public.quotes;

create policy "Active quotes are public" on public.quotes
for select to anon, authenticated
using (is_active = true or (select private.is_editor()));

create policy "Editors insert quotes" on public.quotes
for insert to authenticated with check ((select private.is_editor()));
create policy "Editors update quotes" on public.quotes
for update to authenticated using ((select private.is_editor()))
with check ((select private.is_editor()));
create policy "Editors delete quotes" on public.quotes
for delete to authenticated using ((select private.is_editor()));

-- Optional starter quotes; duplicates are skipped.
insert into public.quotes (text, attribution, source)
select v.text, v.attribution, v.source
from (values
  ('The unexamined life is not worth living.', 'Socrates', 'Plato, Apology 38a'),
  ('I think, therefore I am.', 'René Descartes', 'Discourse on Method'),
  ('Knowledge itself is power.', 'Francis Bacon', 'Meditationes Sacrae'),
  ('Wonder is the feeling of a philosopher, and philosophy begins in wonder.', 'Plato', 'Theaetetus 155d'),
  ('The reading of all good books is like conversation with the finest minds of past centuries.', 'René Descartes', 'Discourse on Method')
) as v(text, attribution, source)
where not exists (select 1 from public.quotes q where q.text = v.text);
