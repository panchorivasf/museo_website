// Sending through Resend (https://resend.com/docs/api-reference).
//
// Secrets (supabase secrets set ...):
//   RESEND_API_KEY   required; without it every send is recorded as failed
//   EMAIL_FROM       default "Museo Bioacústico <talleres@museobioacustico.org>"
//   EMAIL_REPLY_TO   default "contacto@museobioacustico.org"
//
// Messages with attachments go one by one; the rest go through the batch endpoint,
// 100 per request. Requests are spaced to stay under Resend's default limit of
// 2 requests per second.

const API = 'https://api.resend.com';
const BATCH_MAX = 100;
const GAP_MS = 600;

export interface Outgoing {
  to: string;
  subject: string;
  html: string;
  text: string;
  attachments?: { filename: string; content: string }[];
}

export type SendResult = { ok: true; id: string | null } | { ok: false; error: string };

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

export function toBase64(s: string): string {
  const bytes = new TextEncoder().encode(s);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(bin);
}

async function post(path: string, payload: unknown, key: string): Promise<{ ok: boolean; body: any; error?: string }> {
  for (let attempt = 0; attempt < 4; attempt++) {
    const res = await fetch(API + path, {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const body = await res.json().catch(() => null);
    if (res.status === 429 && attempt < 3) {
      const wait = Number(res.headers.get('retry-after')) || 1;
      await sleep(wait * 1000);
      continue;
    }
    if (!res.ok) {
      return { ok: false, body, error: body?.message || `Resend respondió ${res.status}` };
    }
    return { ok: true, body };
  }
  return { ok: false, body: null, error: 'Resend: demasiadas solicitudes' };
}

export async function sendEmails(msgs: Outgoing[]): Promise<SendResult[]> {
  const key = Deno.env.get('RESEND_API_KEY');
  if (!key) return msgs.map(() => ({ ok: false, error: 'RESEND_API_KEY no está configurada' }));

  const from = Deno.env.get('EMAIL_FROM') || 'Museo Bioacústico <talleres@museobioacustico.org>';
  const replyTo = Deno.env.get('EMAIL_REPLY_TO') || 'contacto@museobioacustico.org';
  const shape = (m: Outgoing) => ({
    from,
    to: [m.to],
    reply_to: replyTo,
    subject: m.subject,
    html: m.html,
    text: m.text,
    ...(m.attachments?.length ? { attachments: m.attachments } : {}),
  });

  const results: SendResult[] = new Array(msgs.length);
  const single: number[] = [];
  const batchable: number[] = [];
  msgs.forEach((m, i) => (m.attachments?.length ? single : batchable).push(i));

  let first = true;
  const pace = async () => {
    if (!first) await sleep(GAP_MS);
    first = false;
  };

  for (const i of single) {
    await pace();
    const r = await post('/emails', shape(msgs[i]), key);
    results[i] = r.ok ? { ok: true, id: r.body?.id ?? null } : { ok: false, error: r.error! };
  }

  for (let s = 0; s < batchable.length; s += BATCH_MAX) {
    const chunk = batchable.slice(s, s + BATCH_MAX);
    await pace();
    const r = await post('/emails/batch', chunk.map(i => shape(msgs[i])), key);
    chunk.forEach((i, k) => {
      results[i] = r.ok
        ? { ok: true, id: r.body?.data?.[k]?.id ?? null }
        : { ok: false, error: r.error! };
    });
  }

  return results;
}
