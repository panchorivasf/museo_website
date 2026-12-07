// POST { event_id, name, email, institution?, country?, consent: true,
//        captcha?: string, website?: string (honeypot, must stay empty) }
// → { status: 'confirmed' | 'waitlisted', existing: boolean, emailed: boolean }
//
// Registers a visitor and emails them. The registrant's private link is never
// returned here, only emailed: knowing someone's address must not be enough to see
// their join link or cancel their seat.

import { EMAIL_RE, UUID_RE, handle, json, preflight, readJson, str } from '../_shared/http.ts';
import { deliver, loadEvent, must, serviceClient } from '../_shared/deliver.ts';
import type { RegRow } from '../_shared/templates.ts';

// Someone signing up twice gets their email again, but not more often than this,
// so the form can't be used to flood an inbox.
const RESEND_AFTER_MS = 10 * 60 * 1000;

async function captchaOk(token: string, ip: string | null): Promise<boolean> {
  const secret = Deno.env.get('TURNSTILE_SECRET_KEY');
  if (!secret) return true; // Turnstile not set up: honeypot only
  if (!token) return false;
  const form = new FormData();
  form.append('secret', secret);
  form.append('response', token);
  if (ip) form.append('remoteip', ip);
  const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body: form });
  const out = await res.json().catch(() => null);
  return !!out?.success;
}

Deno.serve(handle(async (req) => {
  const early = preflight(req);
  if (early) return early;

  const body = await readJson(req);
  if (!body) return json({ error: 'bad_request' }, 400);

  // Bots fill every field; people never see this one.
  if (str(body.website)) return json({ status: 'confirmed', existing: false, emailed: true });

  const eventId = str(body.event_id);
  const name = str(body.name, 300);
  const email = str(body.email, 400).toLowerCase();
  const institution = str(body.institution, 300);
  const country = str(body.country, 200);

  if (!UUID_RE.test(eventId)) return json({ error: 'bad_request' }, 400);
  if (!name || name.length > 200) return json({ error: 'invalid', field: 'name' }, 400);
  if (!EMAIL_RE.test(email) || email.length > 320) return json({ error: 'invalid', field: 'email' }, 400);
  if (institution.length > 200) return json({ error: 'invalid', field: 'institution' }, 400);
  if (country.length > 100) return json({ error: 'invalid', field: 'country' }, 400);
  if (body.consent !== true) return json({ error: 'consent_required' }, 400);

  const ip = req.headers.get('cf-connecting-ip') || req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || null;
  if (!(await captchaOk(str(body.captcha, 4000), ip))) return json({ error: 'captcha_failed' }, 400);

  const db = serviceClient();
  const { data, error } = await db.rpc('register_for_event', {
    p_event_id: eventId,
    p_name: name,
    p_email: email,
    p_institution: institution,
    p_country: country,
  }).single();

  if (error) {
    const known = ['event_full', 'registration_closed', 'event_not_found'].find(c => error.message.includes(c));
    if (!known) console.error('register_for_event failed', error.message);
    return json({ error: known ?? 'server_error' }, known === 'event_not_found' ? 404 : known ? 409 : 500);
  }

  const { r_id, r_status, r_existing } = data as { r_id: string; r_status: string; r_existing: boolean };

  const loaded = await loadEvent(db, eventId);
  const reg = must(await db.from('event_registrations')
    .select('id, name, email, token, status, confirmation_sent_at')
    .eq('id', r_id)
    .single(), 'event_registrations');

  let emailed = false;
  if (loaded && reg) {
    const lastSent = reg.confirmation_sent_at ? Date.parse(reg.confirmation_sent_at) : 0;
    if (!r_existing || Date.now() - lastSent > RESEND_AFTER_MS) {
      const res = await deliver(db, loaded.event, loaded.priv, [{
        reg: reg as RegRow,
        kind: r_status === 'confirmed' ? 'confirmation' : 'waitlisted',
      }]);
      emailed = res.sent > 0;
    } else {
      emailed = true; // sent a few minutes ago
    }
  }

  return json({ status: r_status, existing: r_existing, emailed });
}));
