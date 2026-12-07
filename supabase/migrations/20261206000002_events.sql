-- Talleres: events, registrations and the emails sent about them.
--
-- Visitors never touch the registration tables directly. They register, look up
-- and cancel through the Edge Functions in supabase/functions (register,
-- registration), which use the service role and the functions below. Admins read
-- and edit everything from the admin panel (RLS: public.is_admin(), from the
-- previous migration). The video link lives in its own admin-only table so it can
-- never leak through the public events query.

create table if not exists public.events (
  id uuid primary key default gen_random_uuid(),
  slug text unique not null check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  title text not null,
  -- One or two lines for the list of talleres.
  summary text,
  -- Plain text; blank lines separate paragraphs.
  description text,
  cover_image_url text,
  starts_at timestamptz not null,
  ends_at timestamptz,
  -- IANA zone the times are shown in (emails, calendar files, the event page).
  timezone text not null default 'America/Santiago',
  location_label text not null default 'En línea',
  -- Null = no limit.
  capacity integer check (capacity is null or capacity > 0),
  waitlist_enabled boolean not null default true,
  registration_open boolean not null default true,
  registration_closes_at timestamptz,
  published boolean not null default false,
  -- Automatic reminders, sent by the send-reminders function.
  reminder_24h boolean not null default true,
  reminder_1h boolean not null default true,
  -- Optional questions on the form.
  ask_institution boolean not null default true,
  ask_country boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_at is null or ends_at > starts_at)
);

create table if not exists public.event_private (
  event_id uuid primary key references public.events(id) on delete cascade,
  -- Zoom / Meet / Jitsi link. Sent only to confirmed registrants.
  join_url text,
  -- Meeting ID, passcode or other instructions for joining.
  join_details text,
  updated_at timestamptz not null default now()
);

create table if not exists public.event_registrations (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events(id) on delete cascade,
  -- Secret that opens the registrant's own page (status, video link, cancel).
  token uuid not null unique default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 200),
  email text not null check (char_length(email) <= 320 and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  institution text check (institution is null or char_length(institution) <= 200),
  country text check (country is null or char_length(country) <= 100),
  status text not null default 'confirmed' check (status in ('confirmed', 'waitlisted', 'cancelled')),
  consent_at timestamptz not null,
  attended boolean not null default false,
  created_at timestamptz not null default now(),
  status_changed_at timestamptz not null default now(),
  confirmation_sent_at timestamptz,
  reminder_24h_sent_at timestamptz,
  reminder_1h_sent_at timestamptz
);

create unique index if not exists event_registrations_event_email
  on public.event_registrations (event_id, lower(email));
create index if not exists event_registrations_event_status
  on public.event_registrations (event_id, status, created_at);

-- One row per email attempted, so admins can see what went out and what failed.
create table if not exists public.event_emails (
  id bigint generated always as identity primary key,
  event_id uuid references public.events(id) on delete cascade,
  registration_id uuid references public.event_registrations(id) on delete set null,
  -- confirmation | waitlisted | promoted | reminder_24h | reminder_1h | reminder
  -- | join_link | cancelled | custom | test
  kind text not null,
  recipient text not null,
  subject text,
  status text not null check (status in ('sent', 'failed')),
  error text,
  provider_id text,
  sent_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists event_emails_event on public.event_emails (event_id, created_at desc);

-- RLS --------------------------------------------------------------------------

alter table public.events enable row level security;
alter table public.event_private enable row level security;
alter table public.event_registrations enable row level security;
alter table public.event_emails enable row level security;

revoke all on table public.event_private, public.event_registrations, public.event_emails from anon;
grant select on table public.events to anon;
grant select, insert, update, delete on table public.events, public.event_private, public.event_registrations to authenticated;
grant select on table public.event_emails to authenticated;

drop policy if exists "Public read published events" on public.events;
create policy "Public read published events"
  on public.events for select using (published);

drop policy if exists "Admins manage events" on public.events;
create policy "Admins manage events"
  on public.events for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

drop policy if exists "Admins manage event_private" on public.event_private;
create policy "Admins manage event_private"
  on public.event_private for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

drop policy if exists "Admins manage event_registrations" on public.event_registrations;
create policy "Admins manage event_registrations"
  on public.event_registrations for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

drop policy if exists "Admins read event_emails" on public.event_emails;
create policy "Admins read event_emails"
  on public.event_emails for select to authenticated
  using (public.is_admin());

create or replace function public.touch_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists events_touch on public.events;
create trigger events_touch before update on public.events
  for each row execute function public.touch_updated_at();
drop trigger if exists event_private_touch on public.event_private;
create trigger event_private_touch before update on public.event_private
  for each row execute function public.touch_updated_at();

-- Functions -----------------------------------------------------------------------

-- Seats taken and left, for the public event page. Counts only, never names.
create or replace function public.event_availability(p_event_id uuid)
returns table (capacity integer, confirmed integer, waitlisted integer, spots_left integer)
language sql
stable
security definer
set search_path = ''
as $$
  with c as (
    select
      count(*) filter (where r.status = 'confirmed')::integer as confirmed,
      count(*) filter (where r.status = 'waitlisted')::integer as waitlisted
    from public.event_registrations r
    where r.event_id = p_event_id
  )
  select e.capacity, c.confirmed, c.waitlisted,
         case when e.capacity is null then null else greatest(e.capacity - c.confirmed, 0) end
  from public.events e, c
  where e.id = p_event_id and (e.published or public.is_admin());
$$;

revoke all on function public.event_availability(uuid) from public;
grant execute on function public.event_availability(uuid) to anon, authenticated, service_role;

-- Registers one person, or reports the registration they already have. Locks the
-- event row so two people can't both take the last seat. Called only by the
-- register Edge Function (service role).
create or replace function public.register_for_event(
  p_event_id uuid,
  p_name text,
  p_email text,
  p_institution text,
  p_country text
)
returns table (r_id uuid, r_status text, r_existing boolean)
language plpgsql
security definer
set search_path = ''
as $$
declare
  e public.events;
  v_existing public.event_registrations;
  v_confirmed integer;
  v_status text;
  v_id uuid;
begin
  select * into e from public.events where id = p_event_id for update;
  if not found or not e.published then
    raise exception 'event_not_found';
  end if;

  select * into v_existing
  from public.event_registrations
  where event_id = e.id and lower(email) = lower(trim(p_email));

  if v_existing.id is not null and v_existing.status <> 'cancelled' then
    return query select v_existing.id, v_existing.status, true;
    return;
  end if;

  if not e.registration_open
     or (e.registration_closes_at is not null and now() > e.registration_closes_at)
     or now() > coalesce(e.ends_at, e.starts_at + interval '2 hours') then
    raise exception 'registration_closed';
  end if;

  select count(*) into v_confirmed
  from public.event_registrations
  where event_id = e.id and status = 'confirmed';

  if e.capacity is null or v_confirmed < e.capacity then
    v_status := 'confirmed';
  elsif e.waitlist_enabled then
    v_status := 'waitlisted';
  else
    raise exception 'event_full';
  end if;

  if v_existing.id is not null then
    -- Signing up again after cancelling: reuse the row, start over.
    update public.event_registrations
    set name = trim(p_name),
        institution = nullif(trim(p_institution), ''),
        country = nullif(trim(p_country), ''),
        status = v_status,
        consent_at = now(),
        created_at = now(),
        status_changed_at = now(),
        confirmation_sent_at = null,
        reminder_24h_sent_at = null,
        reminder_1h_sent_at = null
    where id = v_existing.id
    returning id into v_id;
  else
    insert into public.event_registrations (event_id, name, email, institution, country, status, consent_at)
    values (e.id, trim(p_name), lower(trim(p_email)), nullif(trim(p_institution), ''),
            nullif(trim(p_country), ''), v_status, now())
    returning id into v_id;
  end if;

  return query select v_id, v_status, false;
end
$$;

-- Moves people from the waitlist into free seats, oldest first. Returns who moved.
create or replace function public.promote_waitlist(p_event_id uuid)
returns setof uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  e public.events;
  v_free integer;
begin
  select * into e from public.events where id = p_event_id for update;
  if not found then
    return;
  end if;

  if e.capacity is null then
    v_free := 100000;
  else
    select e.capacity - count(*) into v_free
    from public.event_registrations
    where event_id = e.id and status = 'confirmed';
  end if;

  if v_free <= 0 then
    return;
  end if;

  return query
  update public.event_registrations r
  set status = 'confirmed', status_changed_at = now(), confirmation_sent_at = null
  where r.id in (
    select w.id from public.event_registrations w
    where w.event_id = e.id and w.status = 'waitlisted'
    order by w.created_at
    limit v_free
  )
  returning r.id;
end
$$;

-- Marks the reminders that are due as sent and returns them, so the caller sends
-- each one once even if two runs overlap.
--   24h: from 24 h before the start until 3 h before it, to people who registered
--        before that window opened (later ones just got their confirmation).
--   1h:  from 1 h before the start until the start, to people who registered
--        before that window opened.
create or replace function public.claim_due_reminders(p_kind text)
returns setof public.event_registrations
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_kind = '24h' then
    return query
    update public.event_registrations r
    set reminder_24h_sent_at = now()
    from public.events e
    where e.id = r.event_id
      and e.published and e.reminder_24h
      and now() >= e.starts_at - interval '24 hours'
      and now() < e.starts_at - interval '3 hours'
      and r.status = 'confirmed'
      and r.reminder_24h_sent_at is null
      and r.created_at < e.starts_at - interval '24 hours'
    returning r.*;
  elsif p_kind = '1h' then
    return query
    update public.event_registrations r
    set reminder_1h_sent_at = now()
    from public.events e
    where e.id = r.event_id
      and e.published and e.reminder_1h
      and now() >= e.starts_at - interval '1 hour'
      and now() < e.starts_at
      and r.status = 'confirmed'
      and r.reminder_1h_sent_at is null
      and r.created_at < e.starts_at - interval '1 hour'
    returning r.*;
  else
    raise exception 'unknown reminder kind %', p_kind;
  end if;
end
$$;

revoke all on function public.register_for_event(uuid, text, text, text, text) from public, anon, authenticated;
revoke all on function public.promote_waitlist(uuid) from public, anon, authenticated;
revoke all on function public.claim_due_reminders(text) from public, anon, authenticated;
grant execute on function public.register_for_event(uuid, text, text, text, text) to service_role;
grant execute on function public.promote_waitlist(uuid) to service_role;
grant execute on function public.claim_due_reminders(text) to service_role;
