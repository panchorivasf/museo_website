// POST { token, action?: 'get' | 'cancel' }
// The registrant's own page, opened from the link in their emails: shows their
// status and, once confirmed, the join link; lets them cancel. Cancelling frees
// the seat for the next person on the waitlist, who is told by email.

import { UUID_RE, handle, json, preflight, readJson, str } from '../_shared/http.ts';
import { deliver, loadEvent, must, promoteAndNotify, serviceClient } from '../_shared/deliver.ts';
import { eventIsOver } from '../_shared/eventFormat.js';
import type { RegRow } from '../_shared/templates.ts';

Deno.serve(handle(async (req) => {
  const early = preflight(req);
  if (early) return early;

  const body = await readJson(req);
  const token = str(body?.token);
  const action = str(body?.action) || 'get';
  if (!UUID_RE.test(token) || !['get', 'cancel'].includes(action)) return json({ error: 'bad_request' }, 400);

  const db = serviceClient();
  const reg = must(await db.from('event_registrations')
    .select('id, event_id, name, email, token, status, created_at')
    .eq('token', token)
    .maybeSingle(), 'event_registrations');
  if (!reg) return json({ error: 'not_found' }, 404);

  const loaded = await loadEvent(db, reg.event_id);
  if (!loaded) return json({ error: 'not_found' }, 404);
  const { event, priv } = loaded;

  if (action === 'cancel' && reg.status !== 'cancelled') {
    if (eventIsOver(event)) return json({ error: 'event_over' }, 409);

    const { error } = await db.from('event_registrations')
      .update({ status: 'cancelled', status_changed_at: new Date().toISOString() })
      .eq('id', reg.id);
    if (error) return json({ error: 'server_error' }, 500);

    const wasConfirmed = reg.status === 'confirmed';
    reg.status = 'cancelled';
    await deliver(db, event, priv, [{ reg: reg as RegRow, kind: 'cancelled' }]);
    if (wasConfirmed) await promoteAndNotify(db, event, priv);
  }

  return json({
    registration: { name: reg.name, email: reg.email, status: reg.status, created_at: reg.created_at },
    event,
    join: reg.status === 'confirmed'
      ? { url: priv?.join_url ?? null, details: priv?.join_details ?? null }
      : null,
  });
}));
