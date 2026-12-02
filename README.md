# Mind Palace by RLABS

A Supabase-backed, multi-author knowledge publication. The public site and editorial workspace use Supabase as the source of truth; article content, categories, author profiles, pitches, and workflow status are not stored as frontend mock data.

## Included

- Public article feed, featured articles, search, category filters, and Markdown reader
- Supabase email/password authentication and role-aware access
- Article drafts, editing, cover-image uploads, and editorial review with revision requests, author-visible feedback, and resubmission
- Admin/editor dashboard for full-article review, contributor applications, category management, article pitches, and a database-managed quote library
- Public article-pitch form stored in Supabase
- Rotating homepage quotes loaded from Supabase and manageable by editors
- PostgreSQL schema, RLS policies, Storage policies, and an additive update for existing projects

## Run locally

1. Use Node.js 22 or later.
2. Install dependencies: `npm install`
3. Check `.env` has `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`.
4. Run `npm run dev`.

Read [SETUP.md](SETUP.md) before applying SQL or deploying. For a project that already ran the original schema, follow the additive migrations in `supabase/migrations/`. The connected Mind Palace project has already received these migrations.

## Project layout

- `src/main.js` — application logic and Supabase data access
- `src/styles.css` — visual system and responsive styles
- `supabase/migrations/` — fresh-install database schema
- `supabase-setup.sql` — complete schema for fresh setup
- `supabase-category-management.sql` — additive update for an existing database
- `.env.example` — required frontend configuration template

Only the Supabase publishable key belongs in the browser environment. Never add a service-role or secret key to this project.


## Final build notes

- Uses the existing Version 4 Supabase environment configuration in `.env`; do not replace it with placeholder values.
- Categories, articles, author profiles, article pitches, and quotes are database-backed.
- Admin category creation validates duplicate names/slugs and reports Supabase errors without depending on the published-article feed.
- Editorial Review opens the full article with rendered, sanitized Markdown, supports Publish/Reject, and lets editors request revisions with comments. Writers see those comments in their dashboard, edit the same article, and resubmit it to the queue. Review feedback history is retained.
- Dynamic quotes are loaded from `public.quotes` and rotate on the homepage.

## December 2026 repair notes

The connected Mind Palace Supabase project has already received the two additive migrations in `supabase/migrations/`:

- `20261201220703_fix_anonymous_public_read_policy_helpers.sql` fixes anonymous read access to published articles, active quotes, visible comments, and published article tags while keeping the role helper in the non-exposed `private` schema.
- `20261201220734_relax_editorial_minimum_length_constraints.sql` keeps required fields and maximum lengths but removes the overly strict minimum character counts that rejected short pitches, applications, quotes, and concise article copy.

Do not rerun the initial setup SQL against the existing project. The numbered repair migrations are included for reference and for applying to a separate installation after its initial schema is created.

The frontend now uses in-app decision dialogs instead of browser `prompt()` / `confirm()` boxes, and approved contributors see explicit writing/workspace actions.


### Editorial revision workflow

The connected Supabase project has also received `20261202100000_add_editorial_revision_feedback.sql`. It creates `public.article_review_feedback` with RLS: authors can read feedback for their own articles, while editors/admins can read feedback and insert review notes. Requesting revisions stores the note and moves the article to the existing `rejected` state (shown to the author as **Changes requested**); the author can edit and resubmit the same article as `pending`. Previous notes remain available in the review history.


### Admin form event handling fix
The category and quote forms are rendered dynamically in the admin dashboard. Their delegated submit handler now reads the submitted form from `event.target` (rather than the document-level `event.currentTarget`), validates the form element, and reports asynchronous failures through the dashboard notification.

## Homepage featured articles

Editors and admins can manage the homepage's **Featured Reading** selection from the Admin Portal. Only published articles can be featured, and the homepage displays up to three, ordered by the most recent feature selection. Removing a feature does not unpublish the article. If all three slots are occupied, the editor must confirm before the oldest featured article is replaced. The database RPC enforces the three-article limit and editor-only access atomically.

The migration `20261202113000_add_editorial_featured_article_management.sql` adds `featured_at` and the `set_article_featured` RPC. It has already been applied to the connected Supabase project.

A second migration, `20261202114500_clear_featured_status_when_article_unpublished.sql`, ensures an article automatically leaves the featured selection whenever its status changes away from `published`. This migration has also been applied to the connected Supabase project.
