// Admin-only actions behind the buttons in /admin/talleres. The caller's session
// token must belong to a user listed in admin_users.
//
// POST { action: 'send', event_id, kind, audience, registration_ids?, subject?, body?, test? }
//   kind:     confirmation | reminder | join_link | custom
//   audience: confirmed | waitlisted | active | attended | selected
//   test:     send one sample to the admin's own address instead
// POST { action: 'promote', event_id }               fill free seats from the waitlist
// POST { action: 'cancel', registration_id, notify }  cancel someone (and promote)

import { UUID_RE, handle, json, preflight, readJson, str } from '../_shared/http.ts';
import { deliver, loadEvent, must, promoteAndNotify, serviceClient, type Item } from '../_shared/deliver.ts';
import type { Kind, RegRow } from '../_shared/templates.ts';

const MAX_RECIPIENTS = 1000;
const KINDS = ['confirmation', 'reminder', 'join_link', 'custom'];
const AUDIENCES = ['confirmed', 'waitlisted', 'active', 'attended', 'selected'];

Deno.serve(handle(async (req) => {
  const early = preflight(req);
  if (early) return early;

  const db = serviceClient();
  const jwt = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  const { data: auth } = await db.auth.getUser(jwt);
  const user = auth?.user;
  if (!user) return json({ error: 'unauthorized' }, 401);
  const admin = must(await db.from('admin_users').select('user_id').eq('user_id', user.id).maybeSingle(), 'admin_users');
  if (!admin) return json({ error: 'forbidden' }, 403);

  const body = await readJson(req);
  if (!body) return json({ error: 'bad_request' }, 400);
  const action = str(body.action);

  if (action === 'cancel') {
    const regId = str(body.registration_id);
    if (!UUID_RE.test(regId)) return json({ error: 'bad_request' }, 400);
    const reg = must(await db.from('event_registrations')
      .select('id, event_id, name, email, token, status')
      .eq('id', regId)
      .maybeSingle(), 'event_registrations');
    if (!reg) return json({ error: 'not_found' }, 404);
    const loaded = await loadEvent(db, reg.event_id);
    if (!loaded) return json({ error: 'not_found' }, 404);
    if (reg.status === 'cancelled') return json({ promoted: 0 });

    must(await db.from('event_registrations')
      .update({ status: 'cancelled', status_changed_at: new Date().toISOString() })
      .eq('id', reg.id), 'cancel');
    if (body.notify === true) {
      await deliver(db, loaded.event, loaded.priv, [{ reg: { ...reg, status: 'cancelled' } as RegRow, kind: 'cancelled' }], user.id);
    }
    const promoted = reg.status === 'confirmed'
      ? await promoteAndNotify(db, loaded.event, loaded.priv, user.id)
      : 0;
    return json({ promoted });
  }

  const eventId = str(body.event_id);
  if (!UUID_RE.test(eventId)) return json({ error: 'bad_request' }, 400);
  const loaded = await loadEvent(db, eventId);
  if (!loaded) return json({ error: 'not_found' }, 404);
  const { event, priv } = loaded;

  if (action === 'promote') {
    const promoted = await promoteAndNotify(db, event, priv, user.id);
    return json({ promoted });
  }

  if (action !== 'send') return json({ error: 'bad_request' }, 400);

  const kind = str(body.kind);
  const audience = str(body.audience) || 'confirmed';
  if (!KINDS.includes(kind) || !AUDIENCES.includes(audience)) return json({ error: 'bad_request' }, 400);

  let custom: { subject: string; body: string } | undefined;
  if (kind === 'custom') {
    custom = { subject: str(body.subject, 300), body: str(body.body, 20000) };
    if (!custom.subject || !custom.body) return json({ error: 'invalid', field: 'message' }, 400);
  }

  // A sample to the admin, with made-up registrant details.
  if (body.test === true) {
    if (!user.email) return json({ error: 'no_admin_email' }, 400);
    const reg: RegRow = {
      id: null,
      name: (user.user_metadata?.full_name as string) || 'Nombre Apellido',
      email: user.email,
      token: '00000000-0000-0000-0000-000000000000',
      status: 'confirmed',
    };
    const res = await deliver(db, event, priv, [{
      reg, kind: kind as Kind, custom, logKind: 'test', subjectPrefix: '[Prueba] ',
    }], user.id);
    return json({ ...res, skipped: 0, to: user.email });
  }

  let q = db.from('event_registrations')
    .select('id, name, email, token, status')
    .eq('event_id', eventId)
    .order('created_at')
    .limit(MAX_RECIPIENTS + 1);
  if (audience === 'confirmed') q = q.eq('status', 'confirmed');
  else if (audience === 'waitlisted') q = q.eq('status', 'waitlisted');
  else if (audience === 'active') q = q.in('status', ['confirmed', 'waitlisted']);
  else if (audience === 'attended') q = q.eq('attended', true).neq('status', 'cancelled');
  else {
    const ids = Array.isArray(body.registration_ids) ? body.registration_ids.filter(x => typeof x === 'string' && UUID_RE.test(x)) : [];
    if (!ids.length) return json({ error: 'no_recipients' }, 400);
    q = q.in('id', ids.slice(0, MAX_RECIPIENTS)).neq('status', 'cancelled');
  }

  const regs = must(await q, 'event_registrations');
  if ((regs?.length || 0) > MAX_RECIPIENTS) return json({ error: 'too_many_recipients', max: MAX_RECIPIENTS }, 400);

  // The join link and reminders are only for people who hold a seat.
  const items: Item[] = [];
  let skipped = 0;
  for (const reg of (regs || []) as RegRow[]) {
    if (kind === 'confirmation') {
      items.push({ reg, kind: reg.status === 'confirmed' ? 'confirmation' : 'waitlisted' });
    } else if (kind === 'custom') {
      items.push({ reg, kind: 'custom', custom });
    } else if (reg.status === 'confirmed') {
      items.push({ reg, kind: kind as Kind });
    } else {
      skipped++;
    }
  }

  const res = await deliver(db, event, priv, items, user.id);
  return json({ ...res, skipped });
}));
