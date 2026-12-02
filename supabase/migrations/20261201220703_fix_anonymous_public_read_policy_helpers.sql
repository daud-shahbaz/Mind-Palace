-- Allow anonymous RLS policy evaluation for published content.
-- The private helper remains outside the exposed Data API schemas.
grant usage on schema private to anon;
grant execute on function private.is_editor() to anon;
