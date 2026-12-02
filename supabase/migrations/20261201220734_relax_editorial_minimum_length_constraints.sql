-- Preserve required fields and upper bounds without arbitrary minimum lengths.
alter table public.quotes drop constraint if exists quotes_text_check;
alter table public.quotes add constraint quotes_text_check
  check (char_length(btrim(text)) between 1 and 500);

alter table public.article_pitches drop constraint if exists article_pitches_name_check;
alter table public.article_pitches add constraint article_pitches_name_check
  check (char_length(btrim(name)) between 1 and 120);
alter table public.article_pitches drop constraint if exists article_pitches_title_check;
alter table public.article_pitches add constraint article_pitches_title_check
  check (char_length(btrim(title)) between 1 and 180);
alter table public.article_pitches drop constraint if exists article_pitches_pitch_check;
alter table public.article_pitches add constraint article_pitches_pitch_check
  check (char_length(btrim(pitch)) between 1 and 5000);

alter table public.contributor_applications drop constraint if exists contributor_applications_reason_check;
alter table public.contributor_applications add constraint contributor_applications_reason_check
  check (char_length(btrim(reason)) between 1 and 3000);

alter table public.articles drop constraint if exists articles_title_check;
alter table public.articles add constraint articles_title_check
  check (char_length(btrim(title)) between 1 and 180);
alter table public.articles drop constraint if exists articles_excerpt_check;
alter table public.articles add constraint articles_excerpt_check
  check (char_length(btrim(excerpt)) between 1 and 300);
