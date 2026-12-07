# Talleres, admin permissions and email: setup

What was added:

- **Admin permissions**: only users listed in `admin_users` can edit content, upload to Storage or open
  `/admin`. Before this, any account (anyone can sign up at `/register`) could edit everything.
- **Talleres**: `/talleres` (list), `/talleres/<slug>` (page + registration form),
  `/talleres/inscripcion/<token>` (each registrant's own page: status, join link, cancel), and the
  **Talleres** tab in `/admin` (create events, see registrations, attendance, CSV, email buttons).
- **Emails** (sent through Resend from `talleres@museobioacustico.org`, replies go to `contacto@`):
  - automatic: confirmation with calendar invite, waitlist notice, "a seat opened up", cancellation,
    reminders 24 h and 1 h before (each reminder can be switched off per event);
  - buttons in the admin: resend confirmation, send reminder now, send join link, write a custom message,
    each with "send me a test first".

Do the steps in this order. Steps 1–2 can be done today; the site keeps working throughout.

## 1. Database: admin permissions and talleres tables

In Supabase → SQL Editor, run these files one at a time, in order:

1. `supabase/migrations/20261206000001_admin_roles.sql`
2. `supabase/migrations/20261206000002_events.sql`
3. `supabase/migrations/20261207000001_service_role_grants.sql` (lets the Edge Functions use the
   tables; without it they fail with "permission denied")

Then add the admins (otherwise nobody can edit the site):

```sql
-- See every account; check for ones you don't recognise.
select id, email, created_at from auth.users order by created_at;

-- Make yourself (and each other editor) an admin.
insert into public.admin_users (user_id, email)
  select id, email from auth.users where email = 'YOUR-LOGIN-EMAIL';
```

Then **Authentication → Sign In / Providers → turn off "Allow new users to sign up"**. Visitors don't
need accounts; registrations for talleres don't use them. Delete any account you don't recognise
(Authentication → Users).

Check: log in at `/login`. Your account opens `/admin`; any other account sees "Sin acceso".

## 2. Sending domain (Resend)

1. Create a Resend account at resend.com **with a museum address**, not a personal one.
2. **Domains → Add domain** → `museobioacustico.org`.
   Resend suggests a subdomain to keep its sending reputation separate. At the museum's volume the root
   domain is fine and gives the cleaner address `talleres@museobioacustico.org`. Its records don't touch
   the root's MX records, so they don't interfere with receiving mail at `contacto@`.
3. If Resend offers **Auto configure** with Cloudflare, use it. Otherwise, in Cloudflare → DNS, add the
   records exactly as Resend shows them (copy and paste), all with the proxy set to **DNS only**:
   - `TXT  resend._domainkey` (DKIM)
   - `MX   send` (priority 10) and `TXT send` (SPF): on the `send` subdomain only
4. Add a DMARC record if there is none yet (Cloudflare → DNS → Add record):
   `TXT  _dmarc  v=DMARC1; p=none; rua=mailto:contacto@museobioacustico.org`
5. Back in Resend, **Verify**. Usually done within 15 minutes.
6. **API Keys → Create**: permission "Sending access", domain `museobioacustico.org`. Copy the key
   (it is shown once) for step 4.

Free plan: 100 emails/day, 3,000/month. A workshop with 150 people sends about 450 (confirmation +
two reminders), spread over days, so it fits unless many people sign up on the same day. For larger
events use the Pro plan for that month.

## 3. Bot protection (Cloudflare Turnstile, recommended)

Cloudflare dashboard → **Turnstile → Add widget** → hostname `museobioacustico.org` (add `localhost`
for testing), mode "Managed". It gives a **site key** (public) and a **secret key**.

- Site key: add `VITE_TURNSTILE_SITE_KEY=<site key>` to the site's environment variables where it is
  hosted, and to `.env.local` for local work, then redeploy the site.
- Secret key: goes to Supabase in step 4.

Without these the form still works and is protected only by a hidden honeypot field.

## 4. Deploy the Edge Functions

The Supabase CLI on this computer is signed in to a different Supabase account. Sign in with the one
that owns the museum's project:

```bash
supabase login
supabase link --project-ref <museum project ref>   # the "xxxx" in https://xxxx.supabase.co

# CRON_SECRET: any long random string; you'll need it again in step 5.
supabase secrets set \
  RESEND_API_KEY=re_... \
  EMAIL_FROM="Museo Bioacústico <talleres@museobioacustico.org>" \
  EMAIL_REPLY_TO=contacto@museobioacustico.org \
  SITE_URL=https://museobioacustico.org \
  CRON_SECRET=<long random string> \
  TURNSTILE_SECRET_KEY=<turnstile secret>

supabase functions deploy register registration events-admin send-reminders
```

(On PowerShell, put each `KEY=value` on one line instead of using `\`.)

## 5. Automatic reminders

In the SQL Editor, store the two values the scheduled job needs, then run the third migration:

```sql
select vault.create_secret('https://<project ref>.supabase.co', 'project_url');
select vault.create_secret('<the same CRON_SECRET>', 'cron_secret');
```

Then run `supabase/migrations/20261206000003_reminder_cron.sql`. It calls `send-reminders` every
10 minutes. Check it under Integrations → Cron (job `talleres-send-reminders`).

## 6. Test before announcing

1. Admin → Talleres → **Nuevo taller**: a test event starting in ~26 hours, capacity 1, join link set,
   **Publicado** on.
2. Register on `/talleres/<slug>` with your address → confirmation email with calendar invite and link.
3. Register with a second address → waitlist email.
4. Open "Ver o cancelar tu inscripción" from the first email and cancel → cancellation email to the
   first address, "se liberó un cupo" to the second.
5. In the admin, try each email button with **Enviarme una prueba**.
6. Wait for the 24-hour reminder (or check the "Correos enviados" list), then delete the test event.

If an email doesn't arrive: the event's **Correos enviados** list shows the error, and
Resend → Emails shows what Resend did with it.

---

## Google Workspace for Nonprofits (contacto@ as a real mailbox)

Today `contacto@museobioacustico.org` is a Cloudflare Email Routing forward: it receives and forwards,
but replies come from a personal address. Workspace gives real mailboxes on the domain, free for
eligible nonprofits. Chile is a supported country.

**Prerequisites**: the corporation's legal registration (certificado de vigencia de persona jurídica
sin fines de lucro, RUT) and a public description of its activities. Google excludes government
bodies, hospitals, schools and universities, which doesn't affect the museum.

1. **Apply**: google.com/nonprofits → Get started, signing in with a Google account for the museum
   (not a personal one). Fill in the organisation's details.
2. **Verification by Goodstack** (Google's verification partner, formerly Percent). It checks that the
   corporation is registered and active. It usually takes 3–5 business days, sometimes up to 2 weeks.
   Emails come from `verifications@mail.goodstack.org`; check spam.
3. Once approved, in the Google for Nonprofits console **activate Google Workspace for Nonprofits**
   and sign up with the domain `museobioacustico.org`.
4. **Verify the domain**: Workspace gives a `TXT` record (`google-site-verification=...`). Add it in
   Cloudflare → DNS.
5. **Create the accounts before moving mail.** For example, one account per person
   (`francisco@…`) plus `contacto@` as a **Google Group** of type collaborative inbox, with the admins as
   members. Groups are free and several people can answer from them.
6. **Move incoming mail to Google** (receiving switches over once DNS updates; nothing is lost if the
   accounts already exist):
   - Cloudflare → Email → Email Routing → **disable** it (this removes Cloudflare's MX records).
   - Add the MX record Workspace shows (currently `smtp.google.com`, priority 1).
   - Change the root SPF record `v=spf1 include:_spf.mx.cloudflare.net ~all` to
     `v=spf1 include:_spf.google.com ~all`. Resend's SPF is on `send.` and is not affected.
7. In the Workspace admin console → Apps → Gmail → **Authenticate email** → generate the DKIM key and
   add the `google._domainkey` TXT record in Cloudflare, then click **Start authentication**.
8. Each admin, in Gmail → Settings → Accounts → **Send mail as** → add `contacto@museobioacustico.org`,
   so they can reply as contacto@.

The website's emails keep going out through Resend, with replies landing in the new contacto@ inbox.
