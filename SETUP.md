# MIND PALACE by RLABS — setup guide

This repository is a full-stack-ready frontend starter using Vite, Supabase Auth, PostgreSQL, RLS and Storage.

## 1. Requirements

- Node.js 20.19+ or 22.12+
- A Supabase account and project
- Git (recommended)

## 2. Supabase project

The Mind Palace project is already created in Supabase. Its URL and browser-safe publishable key are configured in the local `.env` file. The database schema is deployed through the migration. The frontend reads articles, authors, categories, and publication metadata from Supabase; it does not contain a hardcoded article catalogue. Do not commit `.env` to Git.

Do not run this schema on a database containing existing production tables with the same names unless you have reviewed the SQL first.

## 3. Create the first admin account

1. Run the frontend locally (steps below) and create your account.
2. Confirm your email if email confirmation is enabled, then sign in.
3. For the existing Mind Palace project, your account is already registered and its database role is `admin`; you do not need to run the promotion query again. For a completely new project, register the first account and use this one-time SQL statement after replacing the email:

```sql
update public.profiles p
set role = 'admin', contributor_status = 'approved'
from auth.users u
where p.id = u.id
  and u.email = 'YOUR_EMAIL_HERE';
```

This is a one-time bootstrap action. Never expose the database owner key or service-role/secret key in frontend code. The profile role is not editable by ordinary users under the included RLS policy.

## 4. Configure Supabase Auth

In Supabase Dashboard → **Authentication → URL Configuration**:

- Site URL for local development: `http://localhost:5173`
- Add Redirect URL: `http://localhost:5173/**`
- Before launch, add your deployed domain and its auth callback/redirect URLs.

In **Authentication → Providers → Email**, decide whether to require email confirmation. For production, keep confirmation enabled and configure SMTP so messages are reliably delivered. The built-in email sender is intended for testing and has rate limits.

## 5. Configure frontend environment

The supplied `.env` is already configured for the existing Mind Palace Supabase project. You normally do not need to edit it. If you move this project to another computer and the `.env` file is missing, copy `.env.example` to `.env` and set your project URL and browser-safe publishable key. Do not use a secret/service-role key. Example:

```env
VITE_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_YOUR_KEY
```

The publishable key is designed for browser exposure. Security comes from RLS policies. **Never put an `sb_secret_...` or legacy `service_role` key in `.env` for this frontend.**

## 6. Existing database: apply the category-management update

If you already ran the original setup SQL before this version, `supabase-category-management.sql` applies the category-management and article-pitch additions without recreating or deleting existing records. The connected Mind Palace project has already received these updates, so do not run it again there. Fresh installs already include the same schema in `supabase-setup.sql` and the migration files.

## 7. Editorial review and dynamic quotes

The Review action opens a full article preview with rendered Markdown, author, category, excerpt, and cover image. Editors can publish or reject from that preview. The homepage quote is loaded from `public.quotes` and rotates automatically; editors can add or remove quotes in Admin Portal → Quote library. Quotes are database records, not frontend constants.

The connected Mind Palace Supabase project already has the `public.quotes` table and five active quotes. Do not rerun a migration on that project. For another existing project, review and run `supabase-quotes-migration.sql` only if the table is absent. Fresh installs include the quotes table in `supabase-setup.sql`.

## 8. Install and run

From the project directory:

```bash
npm install
npm run dev
```

Open the local URL printed by Vite, normally http://localhost:5173.

Build production files:

```bash
npm run build
npm run preview
```

## 8. First-use workflow

1. Sign in with the existing admin account. Its `profiles.role` is already `admin`.
2. Click **Admin portal** to open the editorial dashboard.
3. Manage categories there; changes are stored in Supabase and populate navigation, filters, the article editor, and the pitch form.
4. Use **Pitch an article** to submit a public pitch; it appears in the admin review queue.
5. Use **Write an article** to create a draft or submit it for review.
6. To test contributor workflows, create a second account, submit a contributor application, then approve it from the admin dashboard.
7. Approved contributors can create drafts and submit them for review; editors/admins can publish pending articles.

## 9. Deploy

Recommended: Vercel or Cloudflare Pages.

For Vercel:
1. Push this folder to a GitHub repository.
2. Import the repository in Vercel.
3. Build command: `npm run build`
4. Output directory: `dist`
5. Add `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` as environment variables.
6. Deploy.
7. Add your deployed domain to Supabase Auth → URL Configuration.

## 10. Security and production checklist

- Keep RLS enabled on every public table.
- Never use `user_metadata` to decide admin/editor permissions. This schema uses a database-owned `profiles.role`.
- Never expose secret/service-role keys in browser code or Git.
- Configure custom SMTP, email confirmation and password reset flows.
- Add CAPTCHA/rate limits for public registration and submissions.
- Review Supabase Security Advisor after applying SQL.
- Set up database backups and test restoring them.
- Add moderation and abuse-reporting before opening public comments.
- Add server-side validation/rate limiting for high-volume public submissions.
- Consider a dedicated admin-only workflow for assigning editors and admins.
- The included editor uses Markdown; do not render unsanitized HTML. Article rendering uses Marked + DOMPurify.

## 11. Current scope / known limitations

- Published article feed, category filtering, search, reading modal, signup/login, author draft creation/editing, cover upload, contributor applications, category management, and editorial review are wired to Supabase.
- Article records, categories, author names, counts, featured status, and article pitches are loaded from the database. The six initial categories in the SQL are starter records, not frontend constants; editors/admins can add and delete categories from the dashboard. Public article pitches are stored in Supabase and reviewed in the dashboard.
- Comments, bookmarks, author profile editing, and password reset UI have database foundations but are not yet exposed in the UI.
- The first admin is promoted manually in SQL.
- Article slug collision handling is basic; if two authors use the same title, the database rejects the duplicate. Adjust the slug and retry.
- When an article is submitted for review it becomes `pending`. The author may edit their own pending article; an editor can publish it.
- Before a public launch, test each RLS policy with separate reader, contributor and editor accounts, add CAPTCHA/rate limiting to the public pitch form, configure SMTP, and review the Supabase Security Advisor.

## Supabase references

- API keys: https://supabase.com/docs/guides/getting-started/api-keys
- Row Level Security: https://supabase.com/docs/guides/database/postgres/row-level-security
- Auth: https://supabase.com/docs/guides/auth
- Storage access control: https://supabase.com/docs/guides/storage/security/access-control
