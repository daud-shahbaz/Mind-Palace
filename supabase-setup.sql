-- MIND PALACE by RLABS — initial schema
-- Run this entire file in Supabase Dashboard > SQL Editor.
-- Roles are assigned by an existing admin only. Never trust user_metadata for authorization.

create extension if not exists pgcrypto;

create type public.app_role as enum ('reader','contributor','editor','admin');
create type public.article_status as enum ('draft','pending','published','rejected');
create type public.application_status as enum ('pending','approved','rejected');

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text unique,
  full_name text not null default 'Mind Palace Reader',
  bio text,
  avatar_url text,
  role public.app_role not null default 'reader',
  contributor_status text not null default 'none' check (contributor_status in ('none','pending','approved','rejected')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.categories (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  slug text not null unique,
  description text,
  sort_order int not null default 0,
  created_at timestamptz not null default now()
);

create table public.articles (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null references public.profiles(id) on delete restrict,
  category_id uuid not null references public.categories(id),
  title text not null check (char_length(title) between 5 and 180),
  slug text not null unique,
  excerpt text not null check (char_length(excerpt) between 10 and 300),
  content text not null,
  cover_image_url text,
  status public.article_status not null default 'draft',
  is_featured boolean not null default false,
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.contributor_applications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  reason text not null check (char_length(reason) between 20 and 3000),
  status public.application_status not null default 'pending',
  reviewed_by uuid references public.profiles(id),
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  unique(user_id)
);

create table public.article_pitches (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 2 and 120),
  email text not null,
  title text not null check (char_length(title) between 5 and 180),
  category_id uuid not null references public.categories(id) on delete restrict,
  pitch text not null check (char_length(pitch) between 20 and 5000),
  status text not null default 'pending' check (status in ('pending','accepted','rejected')),
  reviewed_by uuid references public.profiles(id),
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.tags (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  slug text not null unique
);

create table public.article_tags (
  article_id uuid not null references public.articles(id) on delete cascade,
  tag_id uuid not null references public.tags(id) on delete cascade,
  primary key(article_id, tag_id)
);

create table public.comments (
  id uuid primary key default gen_random_uuid(),
  article_id uuid not null references public.articles(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  body text not null check (char_length(body) between 1 and 3000),
  is_visible boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.bookmarks (
  user_id uuid not null references public.profiles(id) on delete cascade,
  article_id uuid not null references public.articles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key(user_id, article_id)
);

create index articles_public_feed_idx on public.articles(status, published_at desc);
create index articles_author_idx on public.articles(author_id, updated_at desc);
create index comments_article_idx on public.comments(article_id, created_at);
create index applications_status_idx on public.contributor_applications(status, created_at);

-- Private helper schema: role lookup without recursive RLS evaluation.
create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated;

create or replace function private.current_app_role()
returns public.app_role
language sql
stable
security definer
set search_path = ''
as $$
  select p.role from public.profiles p where p.id = (select auth.uid())
$$;
revoke all on function private.current_app_role() from public;
grant execute on function private.current_app_role() to authenticated;

create or replace function private.is_editor()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(private.current_app_role() in ('editor','admin'), false)
$$;
revoke all on function private.is_editor() from public;
grant execute on function private.is_editor() to authenticated;

-- Create a reader profile after signup. Authorization role is fixed to reader.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles(id, full_name, username)
  values (
    new.id,
    coalesce(nullif(new.raw_user_meta_data->>'full_name',''), 'Mind Palace Reader'),
    null
  );
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
after insert on auth.users
for each row execute procedure public.handle_new_user();

create or replace function public.touch_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin new.updated_at = now(); return new; end;
$$;
create trigger profiles_touch before update on public.profiles for each row execute procedure public.touch_updated_at();
create trigger articles_touch before update on public.articles for each row execute procedure public.touch_updated_at();

-- RLS on every exposed application table.
alter table public.profiles enable row level security;
alter table public.categories enable row level security;
alter table public.articles enable row level security;
alter table public.contributor_applications enable row level security;
alter table public.article_pitches enable row level security;
alter table public.tags enable row level security;
alter table public.article_tags enable row level security;
alter table public.comments enable row level security;
alter table public.bookmarks enable row level security;

grant select on public.profiles, public.categories, public.articles, public.tags, public.article_tags, public.comments to anon, authenticated;
grant insert, update, delete on public.categories to authenticated;
grant insert, update on public.profiles to authenticated;
grant insert, select, update, delete on public.articles to authenticated;
grant insert, select, update on public.contributor_applications to authenticated;
grant insert on public.article_pitches to anon, authenticated;
grant select, update on public.article_pitches to authenticated;
grant select, insert, delete on public.article_tags to authenticated;
grant select, insert, update, delete on public.comments, public.bookmarks to authenticated;

-- Profiles: public author cards; users may edit their own non-role fields.
create policy "Profiles are publicly readable" on public.profiles for select to anon, authenticated using (true);
create policy "Users and editors update permitted profiles" on public.profiles for update to authenticated
using (
  id = (select auth.uid())
  or ((select private.is_editor()) and role in ('reader','contributor'))
)
with check (
  (id = (select auth.uid()) and role = (select private.current_app_role()))
  or ((select private.is_editor()) and role in ('reader','contributor')
      and contributor_status in ('none','pending','approved','rejected'))
);

-- Categories and tags are publicly readable; editors/admins manage categories.
create policy "Categories are public" on public.categories for select to anon, authenticated using (true);
create policy "Editors insert categories" on public.categories for insert to authenticated
with check ((select private.is_editor()));
create policy "Editors update categories" on public.categories for update to authenticated
using ((select private.is_editor())) with check ((select private.is_editor()));
create policy "Editors delete categories" on public.categories for delete to authenticated
using ((select private.is_editor()));
create policy "Tags are public" on public.tags for select to anon, authenticated using (true);

-- Published articles are public. Editors see all. Authors see their own work.
create policy "Published articles public and own drafts visible" on public.articles for select to anon, authenticated
using (
  status = 'published'
  or (auth.uid() is not null and author_id = (select auth.uid()))
  or (auth.uid() is not null and (select private.is_editor()))
);
create policy "Approved contributors create articles" on public.articles for insert to authenticated
with check (
  author_id = (select auth.uid())
  and (select private.current_app_role()) in ('contributor','editor','admin')
  and status in ('draft','pending')
  and is_featured = false
);
create policy "Authors update own non-published articles; editors update all" on public.articles for update to authenticated
using (
  ((author_id = (select auth.uid())) and status in ('draft','rejected','pending')
    and (select private.current_app_role()) in ('contributor','editor','admin'))
  or (select private.is_editor())
)
with check (
  ((author_id = (select auth.uid())) and (select private.current_app_role()) in ('contributor','editor','admin')
    and status in ('draft','pending','rejected') and is_featured = false)
  or (select private.is_editor())
);
create policy "Authors delete own drafts; editors delete any" on public.articles for delete to authenticated
using (
  ((author_id = (select auth.uid())) and status = 'draft')
  or (select private.is_editor())
);

-- Contributor applications: one per user; only applicant and editors can read.
create policy "Users submit own application" on public.contributor_applications for insert to authenticated
with check (user_id = (select auth.uid()) and status = 'pending');
create policy "Applicants and editors read applications" on public.contributor_applications for select to authenticated
using (user_id = (select auth.uid()) or (select private.is_editor()));
create policy "Editors review applications" on public.contributor_applications for update to authenticated
using ((select private.is_editor()))
with check ((select private.is_editor()));

-- Article pitches: public can submit; only editors/admins can review.
create policy "Anyone can submit an article pitch" on public.article_pitches for insert to anon, authenticated
with check (status = 'pending' and reviewed_by is null and reviewed_at is null);
create policy "Editors read article pitches" on public.article_pitches for select to authenticated
using ((select private.is_editor()));
create policy "Editors review article pitches" on public.article_pitches for update to authenticated
using ((select private.is_editor()))
with check ((select private.is_editor()));

-- Tags can be associated only by an article's author or editor.
create policy "Read article tags" on public.article_tags for select to anon, authenticated using (
  exists(select 1 from public.articles a where a.id=article_id and a.status='published')
  or exists(select 1 from public.articles a where a.id=article_id and (a.author_id=(select auth.uid()) or (select private.is_editor())))
);
create policy "Authors attach tags" on public.article_tags for insert to authenticated with check (
  exists(select 1 from public.articles a where a.id=article_id and (a.author_id=(select auth.uid()) or (select private.is_editor())))
);
create policy "Authors detach tags" on public.article_tags for delete to authenticated using (
  exists(select 1 from public.articles a where a.id=article_id and (a.author_id=(select auth.uid()) or (select private.is_editor())))
);

-- Comments: signed-in users can post; owners can edit/delete; editors moderate.
create policy "Read visible comments" on public.comments for select to anon, authenticated using (is_visible=true or user_id=(select auth.uid()) or (select private.is_editor()));
create policy "Signed-in users comment" on public.comments for insert to authenticated with check (user_id=(select auth.uid()));
create policy "Owners and editors update comments" on public.comments for update to authenticated
using (user_id=(select auth.uid()) or (select private.is_editor()))
with check (user_id=(select auth.uid()) or (select private.is_editor()));
create policy "Owners and editors delete comments" on public.comments for delete to authenticated
using (user_id=(select auth.uid()) or (select private.is_editor()));

-- Bookmarks are private to the owning account.
create policy "Users read own bookmarks" on public.bookmarks for select to authenticated using (user_id=(select auth.uid()));
create policy "Users create own bookmarks" on public.bookmarks for insert to authenticated with check (user_id=(select auth.uid()));
create policy "Users delete own bookmarks" on public.bookmarks for delete to authenticated using (user_id=(select auth.uid()));

-- Storage: public read for article covers and avatars; authenticated users upload into their own folder.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
 ('article-covers','article-covers',true,5242880,array['image/jpeg','image/png','image/webp']),
 ('avatars','avatars',true,2097152,array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set public=excluded.public, file_size_limit=excluded.file_size_limit, allowed_mime_types=excluded.allowed_mime_types;

create policy "Public can view publication images" on storage.objects for select to anon, authenticated
using (bucket_id in ('article-covers','avatars'));
create policy "Users upload own publication images" on storage.objects for insert to authenticated
with check (
  bucket_id in ('article-covers','avatars')
  and (storage.foldername(name))[1] = (select auth.uid())::text
);
create policy "Users update own publication images" on storage.objects for update to authenticated
using (
  bucket_id in ('article-covers','avatars')
  and owner_id = (select auth.uid())::text
)
with check (
  bucket_id in ('article-covers','avatars')
  and owner_id = (select auth.uid())::text
);
create policy "Users delete own publication images" on storage.objects for delete to authenticated
using (
  bucket_id in ('article-covers','avatars')
  and owner_id = (select auth.uid())::text
);

insert into public.categories(name,slug,description,sort_order) values
 ('Artificial Intelligence','artificial-intelligence','Models, agents, and intelligent systems.',1),
 ('Computer Science','computer-science','Systems, algorithms, programming, and foundations.',2),
 ('Deep Learning','deep-learning','Neural networks, representation learning, and research.',3),
 ('Philosophy','philosophy','Ideas, minds, ethics, and meaning.',4),
 ('Mathematics','mathematics','Patterns, proofs, and abstractions.',5),
 ('Science & Other','science-other','Curiosity beyond the usual boundaries.',6)
on conflict (slug) do nothing;

-- IMPORTANT: promote your own account to admin after signing up.
-- Replace the email with the exact email you registered with, then run separately:
-- update public.profiles p set role='admin' from auth.users u where p.id=u.id and u.email='YOUR_EMAIL';


-- Dynamic public quote library. Editors manage the rotation from Admin Portal.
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
create policy "Active quotes are public" on public.quotes
for select to anon, authenticated using (is_active = true or (select private.is_editor()));
create policy "Editors manage quotes" on public.quotes
for all to authenticated using ((select private.is_editor())) with check ((select private.is_editor()));
insert into public.quotes (text, attribution, source)
select v.text, v.attribution, v.source from (values
  ('The unexamined life is not worth living.', 'Socrates', 'Plato, Apology 38a'),
  ('I think, therefore I am.', 'René Descartes', 'Discourse on Method'),
  ('Knowledge itself is power.', 'Francis Bacon', 'Meditationes Sacrae'),
  ('Wonder is the feeling of a philosopher, and philosophy begins in wonder.', 'Plato', 'Theaetetus 155d'),
  ('The reading of all good books is like conversation with the finest minds of past centuries.', 'René Descartes', 'Discourse on Method')
) as v(text, attribution, source)
where not exists (select 1 from public.quotes q where q.text=v.text);
