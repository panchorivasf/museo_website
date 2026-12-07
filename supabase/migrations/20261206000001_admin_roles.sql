-- Admin roles.
--
-- Until now every write policy checked only auth.role() = 'authenticated', and the
-- site has a public /register page, so anyone who created an account could edit or
-- delete species, recordings, posts and publications, read unpublished drafts, and
-- upload to Storage. Being logged in no longer means anything by itself: only users
-- listed in admin_users can write.
--
-- Run after supabase-schema.sql (SQL Editor, or `supabase db push`). Safe to run
-- again. AFTER RUNNING IT, add yourself (and every other editor) as an admin:
--
--   select id, email, created_at from auth.users order by created_at;
--   insert into public.admin_users (user_id, email)
--     select id, email from auth.users where email = 'your-login-email@example.org';
--
-- The first query also shows whether strangers have signed up. Then turn off
-- Authentication → Sign In / Providers → "Allow new users to sign up" in the
-- Supabase dashboard: visitors don't need accounts.

create table if not exists public.admin_users (
  user_id uuid primary key references auth.users(id) on delete cascade,
  email text,
  created_at timestamptz not null default now()
);

alter table public.admin_users enable row level security;
revoke all on table public.admin_users from anon, authenticated;
grant select on table public.admin_users to authenticated;

-- security definer so policies can call it without tripping over admin_users' own
-- RLS; search_path is pinned so the function can't be redirected to other tables.
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.admin_users where user_id = auth.uid());
$$;

revoke all on function public.is_admin() from public;
grant execute on function public.is_admin() to anon, authenticated, service_role;

drop policy if exists "Admins read admin_users" on public.admin_users;
create policy "Admins read admin_users"
  on public.admin_users for select to authenticated
  using (public.is_admin());

-- Content tables: replace the "any logged-in user" policies with admin ones.
do $$
declare
  t text;
  -- tables where the public sees everything
  open_tables text[] := array['species', 'map_recordings'];
  -- tables where the public sees only published rows
  draft_tables text[] := array['blog_posts', 'concepts', 'publications'];
begin
  foreach t in array open_tables || draft_tables loop
    execute format('drop policy if exists %I on public.%I', 'Auth insert ' || t, t);
    execute format('drop policy if exists %I on public.%I', 'Auth update ' || t, t);
    execute format('drop policy if exists %I on public.%I', 'Auth delete ' || t, t);
    execute format('drop policy if exists %I on public.%I', 'Auth read all ' || t, t);

    execute format('drop policy if exists %I on public.%I', 'Admins manage ' || t, t);
    execute format(
      'create policy %I on public.%I for all to authenticated
         using (public.is_admin()) with check (public.is_admin())',
      'Admins manage ' || t, t);

    -- Restrictive policies are ANDed with every other policy, so writes stay
    -- admin-only even if an older permissive policy with a different name was
    -- created by hand in the dashboard.
    execute format('drop policy if exists %I on public.%I', 'Only admins insert ' || t, t);
    execute format(
      'create policy %I on public.%I as restrictive for insert to public
         with check (public.is_admin())',
      'Only admins insert ' || t, t);
    execute format('drop policy if exists %I on public.%I', 'Only admins update ' || t, t);
    execute format(
      'create policy %I on public.%I as restrictive for update to public
         using (public.is_admin()) with check (public.is_admin())',
      'Only admins update ' || t, t);
    execute format('drop policy if exists %I on public.%I', 'Only admins delete ' || t, t);
    execute format(
      'create policy %I on public.%I as restrictive for delete to public
         using (public.is_admin())',
      'Only admins delete ' || t, t);
  end loop;

  -- Drafts: whatever else exists, a non-admin only ever sees published rows.
  foreach t in array draft_tables loop
    execute format('drop policy if exists %I on public.%I', 'Only admins read drafts ' || t, t);
    execute format(
      'create policy %I on public.%I as restrictive for select to public
         using (published or public.is_admin())',
      'Only admins read drafts ' || t, t);
  end loop;
end
$$;

-- Storage (spectrogram images, audio, figures): reading stays as it is, writing is
-- admin-only in every bucket. The service role (dashboard uploads, Edge Functions)
-- bypasses RLS and is not affected.
drop policy if exists "Only admins insert storage" on storage.objects;
create policy "Only admins insert storage"
  on storage.objects as restrictive for insert to public
  with check (public.is_admin());

drop policy if exists "Only admins update storage" on storage.objects;
create policy "Only admins update storage"
  on storage.objects as restrictive for update to public
  using (public.is_admin()) with check (public.is_admin());

drop policy if exists "Only admins delete storage" on storage.objects;
create policy "Only admins delete storage"
  on storage.objects as restrictive for delete to public
  using (public.is_admin());
