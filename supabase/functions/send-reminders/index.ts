// Called every 10 minutes by pg_cron (migration 20261206000003_reminder_cron.sql)
// with the x-cron-secret header. Sends the 24-hour and 1-hour reminders that are
// due; claim_due_reminders marks each one sent first, so overlapping runs never
// send twice. A reminder that fails is logged in event_emails and not retried.

import { handle, json } from '../_shared/http.ts';
import { deliver, loadEvent, serviceClient } from '../_shared/deliver.ts';
import type { Kind, RegRow } from '../_shared/templates.ts';

Deno.serve(handle(async (req) => {
  const expected = Deno.env.get('CRON_SECRET');
  if (!expected || req.headers.get('x-cron-secret') !== expected) return json({ error: 'unauthorized' }, 401);

  const db = serviceClient();
  const summary: Record<string, { sent: number; failed: number }> = {};

  for (const which of ['24h', '1h'] as const) {
    const { data, error } = await db.rpc('claim_due_reminders', { p_kind: which });
    if (error) {
      console.error('claim_due_reminders failed', which, error.message);
      continue;
    }
    const regs = (data || []) as (RegRow & { event_id: string })[];
    const byEvent = new Map<string, RegRow[]>();
    for (const r of regs) {
      if (!byEvent.has(r.event_id)) byEvent.set(r.event_id, []);
      byEvent.get(r.event_id)!.push(r);
    }

    const total = { sent: 0, failed: 0 };
    for (const [eventId, list] of byEvent) {
      const loaded = await loadEvent(db, eventId);
      if (!loaded) continue;
      const res = await deliver(db, loaded.event, loaded.priv,
        list.map(reg => ({ reg, kind: `reminder_${which}` as Kind })));
      total.sent += res.sent;
      total.failed += res.failed;
    }
    summary[which] = total;
  }

  return json(summary);
}));
