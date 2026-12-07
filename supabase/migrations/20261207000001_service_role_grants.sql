-- Let the Edge Functions (which use the service role) read and write the talleres
-- tables and the admin list.
--
-- Newer Supabase projects don't grant table privileges to the API roles
-- automatically, so tables created in the SQL editor were readable by the site
-- (explicit grants to anon/authenticated) but not by the functions: every
-- function query failed with "permission denied". Safe to run again.

grant select on table public.admin_users to service_role;
grant select, insert, update, delete on table
  public.events,
  public.event_private,
  public.event_registrations,
  public.event_emails
to service_role;
grant usage, select on all sequences in schema public to service_role;
