// Database access shared by the functions: load an event, send a set of emails
// about it and record each one in event_emails.

import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2';
import { sendEmails } from './email.ts';
import { compose, siteBase, type EventRow, type Kind, type PrivateRow, type RegRow } from './templates.ts';

export type Db = SupabaseClient;

export function serviceClient(): Db {
  return createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export const EVENT_COLUMNS = 'id, slug, title, summary, starts_at, ends_at, timezone, location_label';

// A query that failed (as opposed to finding nothing). Functions turn it into a
// 500 with the database's message, instead of mistaking it for "not found".
export class DbError extends Error {}

export function must<T>(res: { data: T; error: { message: string } | null }, what: string): T {
  if (res.error) {
    console.error(what, res.error.message);
    throw new DbError(`${what}: ${res.error.message}`);
  }
  return res.data;
}

export async function loadEvent(db: Db, eventId: string): Promise<{ event: EventRow; priv: PrivateRow | null } | null> {
  const event = must(await db.from('events').select(EVENT_COLUMNS).eq('id', eventId).maybeSingle(), 'events');
  if (!event) return null;
  const priv = must(await db.from('event_private').select('join_url, join_details').eq('event_id', eventId).maybeSingle(), 'event_private');
  return { event: event as EventRow, priv: (priv as PrivateRow) ?? null };
}

export interface Item {
  reg: RegRow;
  kind: Kind;
  // Recorded kind, when it differs (test sends are logged as "test").
  logKind?: string;
  custom?: { subject: string; body: string };
  subjectPrefix?: string;
}

export interface DeliverResult {
  sent: number;
  failed: number;
  errors: string[];
}

// Kinds that count as "the registrant has been told their status".
const CONFIRMING = new Set(['confirmation', 'waitlisted', 'promoted']);

export async function deliver(
  db: Db,
  event: EventRow,
  priv: PrivateRow | null,
  items: Item[],
  sentBy: string | null = null,
): Promise<DeliverResult> {
  if (!items.length) return { sent: 0, failed: 0, errors: [] };
  const siteUrl = siteBase();

  const msgs = items.map((it) => {
    const m = compose(it.kind, { event, priv, reg: it.reg, siteUrl, custom: it.custom, test: it.logKind === 'test' });
    return { ...m, to: it.reg.email, subject: (it.subjectPrefix || '') + m.subject };
  });

  const results = await sendEmails(msgs);

  const log = items.map((it, i) => {
    const r = results[i];
    return {
      event_id: event.id,
      registration_id: it.reg.id,
      kind: it.logKind || it.kind,
      recipient: it.reg.email,
      subject: msgs[i].subject,
      status: r.ok ? 'sent' : 'failed',
      error: r.ok ? null : r.error,
      provider_id: r.ok ? r.id : null,
      sent_by: sentBy,
    };
  });
  for (let i = 0; i < log.length; i += 500) {
    const { error } = await db.from('event_emails').insert(log.slice(i, i + 500));
    if (error) console.error('event_emails insert failed', error.message);
  }

  const confirmedIds = items
    .filter((it, i) => results[i].ok && it.reg.id && CONFIRMING.has(it.kind) && !it.logKind)
    .map(it => it.reg.id as string);
  if (confirmedIds.length) {
    await db.from('event_registrations')
      .update({ confirmation_sent_at: new Date().toISOString() })
      .in('id', confirmedIds);
  }

  const errors = [...new Set(results.filter(r => !r.ok).map(r => (r as { error: string }).error))];
  return {
    sent: results.filter(r => r.ok).length,
    failed: results.filter(r => !r.ok).length,
    errors: errors.slice(0, 3),
  };
}

// Fills free seats from the waitlist and tells the people who got one.
export async function promoteAndNotify(
  db: Db,
  event: EventRow,
  priv: PrivateRow | null,
  sentBy: string | null = null,
): Promise<number> {
  const { data: ids, error } = await db.rpc('promote_waitlist', { p_event_id: event.id });
  if (error) {
    console.error('promote_waitlist failed', error.message);
    return 0;
  }
  const list = ((ids as unknown[]) || []).map(x => (typeof x === 'string' ? x : (x as any)?.promote_waitlist)).filter(Boolean);
  if (!list.length) return 0;

  const regs = must(await db.from('event_registrations')
    .select('id, name, email, token, status')
    .in('id', list), 'event_registrations');
  await deliver(db, event, priv, (regs as RegRow[] || []).map(reg => ({ reg, kind: 'promoted' as Kind })), sentBy);
  return list.length;
}
