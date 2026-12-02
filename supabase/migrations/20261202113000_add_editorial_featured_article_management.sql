alter table public.articles
  add column if not exists featured_at timestamptz;

update public.articles
set featured_at = coalesce(published_at, created_at, now())
where is_featured = true and featured_at is null;

with ranked as (
  select id, row_number() over (order by featured_at desc nulls last, published_at desc nulls last, created_at desc) as rn
  from public.articles
  where is_featured = true and status = 'published'
)
update public.articles a
set is_featured = false, featured_at = null
from ranked r
where a.id = r.id and r.rn > 3;

create or replace function public.set_article_featured(
  p_article_id uuid,
  p_featured boolean,
  p_replace_oldest boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = public, private
as $$
declare
  target_status public.article_status;
  featured_count integer;
  replaced_id uuid := null;
  replaced_title text := null;
begin
  if not private.is_editor() then
    raise exception 'Only editors and admins can manage featured articles.';
  end if;

  perform pg_advisory_xact_lock(hashtext('mind_palace_featured_articles'));

  select status into target_status
  from public.articles
  where id = p_article_id
  for update;

  if not found then
    raise exception 'Article not found.';
  end if;

  if p_featured and target_status <> 'published' then
    raise exception 'Only published articles can be featured.';
  end if;

  if not p_featured then
    update public.articles
    set is_featured = false, featured_at = null
    where id = p_article_id;
    return jsonb_build_object('featured', false, 'replaced_id', null);
  end if;

  select count(*) into featured_count
  from public.articles
  where is_featured = true and status = 'published' and id <> p_article_id;

  if featured_count >= 3 then
    if not p_replace_oldest then
      raise exception 'FEATURE_LIMIT: Three articles are already featured.';
    end if;

    select id, title into replaced_id, replaced_title
    from public.articles
    where is_featured = true and status = 'published' and id <> p_article_id
    order by featured_at asc nulls first, published_at asc nulls first, created_at asc
    limit 1
    for update;

    if replaced_id is null then
      raise exception 'Could not identify an article to replace.';
    end if;

    update public.articles
    set is_featured = false, featured_at = null
    where id = replaced_id;
  end if;

  update public.articles
  set is_featured = true, featured_at = now()
  where id = p_article_id;

  return jsonb_build_object(
    'featured', true,
    'replaced_id', replaced_id,
    'replaced_title', replaced_title
  );
end;
$$;

revoke all on function public.set_article_featured(uuid, boolean, boolean) from public, anon;
grant execute on function public.set_article_featured(uuid, boolean, boolean) to authenticated;
