-- Store editorial feedback separately from the article so authors can read
-- revision requests and editors retain a complete feedback history.
create table if not exists public.article_review_feedback (
  id uuid primary key default gen_random_uuid(),
  article_id uuid not null references public.articles(id) on delete cascade,
  reviewer_id uuid not null references public.profiles(id) on delete restrict,
  comments text not null check (char_length(btrim(comments)) between 1 and 5000),
  created_at timestamptz not null default now()
);

create index if not exists article_review_feedback_article_created_idx
  on public.article_review_feedback(article_id, created_at desc);

alter table public.article_review_feedback enable row level security;
grant select, insert on public.article_review_feedback to authenticated;

drop policy if exists "Authors and editors read article review feedback" on public.article_review_feedback;
create policy "Authors and editors read article review feedback"
on public.article_review_feedback for select to authenticated
using (
  exists (
    select 1 from public.articles a
    where a.id = article_id
      and (a.author_id = (select auth.uid()) or (select private.is_editor()))
  )
);

drop policy if exists "Editors add article review feedback" on public.article_review_feedback;
create policy "Editors add article review feedback"
on public.article_review_feedback for insert to authenticated
with check (
  reviewer_id = (select auth.uid())
  and (select private.is_editor())
  and exists (select 1 from public.articles a where a.id = article_id)
);
