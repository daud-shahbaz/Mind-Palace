create or replace function public.clear_featured_when_unpublished()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.status <> 'published' then
    new.is_featured := false;
    new.featured_at := null;
  end if;
  return new;
end;
$$;

drop trigger if exists articles_clear_featured_when_unpublished on public.articles;
create trigger articles_clear_featured_when_unpublished
before update of status on public.articles
for each row
when (new.status <> 'published')
execute function public.clear_featured_when_unpublished();
