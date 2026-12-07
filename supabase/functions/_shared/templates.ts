// The emails about a taller. Each template is a list of blocks rendered twice,
// as HTML and as plain text, so the two versions always say the same thing.

import { formatEventShort, formatEventWhen } from './eventFormat.js';
import { buildIcs } from './ics.js';
import { toBase64, type Outgoing } from './email.ts';

export interface EventRow {
  id: string;
  slug: string;
  title: string;
  summary: string | null;
  starts_at: string;
  ends_at: string | null;
  timezone: string;
  location_label: string;
}

export interface PrivateRow {
  join_url: string | null;
  join_details: string | null;
}

export interface RegRow {
  id: string | null;
  name: string;
  email: string;
  token: string;
  status: string;
}

export type Kind =
  | 'confirmation' | 'waitlisted' | 'promoted'
  | 'reminder_24h' | 'reminder_1h' | 'reminder'
  | 'join_link' | 'cancelled' | 'custom';

export interface Ctx {
  event: EventRow;
  priv: PrivateRow | null;
  reg: RegRow;
  siteUrl: string;
  custom?: { subject: string; body: string };
  // A sample sent to an admin: made-up registrant, so its personal links lead nowhere.
  test?: boolean;
}

type Block =
  | { t: 'p'; text: string }
  | { t: 'event' }
  | { t: 'join' }
  | { t: 'button'; label: string; url: string }
  | { t: 'small'; text: string };

const C = {
  primary: '#085054',
  secondary: '#59AB94',
  bg: '#F4F8F5',
  text: '#16393B',
  muted: '#5B7A7B',
  border: '#D6E5DF',
};

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// Escapes, then turns bare links into <a> and line breaks into <br>.
function richLine(s: string): string {
  return esc(s)
    // Trailing punctuation belongs to the sentence, not the link.
    .replace(/(https?:\/\/[^\s<]*[^\s<.,;:!?)])/g, `<a href="$1" style="color:${C.primary}">$1</a>`)
    .replace(/\n/g, '<br>');
}

export function siteBase(): string {
  return (Deno.env.get('SITE_URL') || 'https://museobioacustico.org').replace(/\/+$/, '');
}

export function personalUrl(ctx: Ctx): string {
  return `${ctx.siteUrl}/talleres/inscripcion/${ctx.reg.token}`;
}

function eventUrl(ctx: Ctx): string {
  return `${ctx.siteUrl}/talleres/${ctx.event.slug}`;
}

function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] || name;
}

function renderHtml(blocks: Block[], ctx: Ctx, heading: string, preheader: string): string {
  const parts = blocks.map((b) => {
    switch (b.t) {
      case 'p':
        return `<p style="margin:0 0 16px;font-size:15px;line-height:1.6;color:${C.text}">${richLine(b.text)}</p>`;
      case 'small':
        return `<p style="margin:0 0 12px;font-size:13px;line-height:1.5;color:${C.muted}">${richLine(b.text)}</p>`;
      case 'button':
        return `<p style="margin:8px 0 20px"><a href="${esc(b.url)}" style="display:inline-block;background:${C.primary};color:#ffffff;text-decoration:none;font-weight:600;font-size:15px;padding:12px 22px;border-radius:8px">${esc(b.label)}</a></p>`;
      case 'event':
        return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 20px;border:1px solid ${C.border};border-radius:10px">
<tr><td style="padding:16px 18px">
<p style="margin:0 0 6px;font-size:17px;font-weight:700;color:${C.primary}">${esc(ctx.event.title)}</p>
<p style="margin:0 0 4px;font-size:14px;color:${C.text}">${esc(formatEventWhen(ctx.event))}</p>
<p style="margin:0;font-size:14px;color:${C.muted}">${esc(ctx.event.location_label || 'En línea')}</p>
</td></tr></table>`;
      case 'join': {
        const url = ctx.priv?.join_url;
        if (!url) {
          return `<p style="margin:0 0 16px;font-size:15px;line-height:1.6;color:${C.text}">Te enviaremos el enlace de acceso antes del taller.</p>`;
        }
        const details = ctx.priv?.join_details
          ? `<p style="margin:0 0 16px;font-size:14px;line-height:1.5;color:${C.text}">${richLine(ctx.priv.join_details)}</p>`
          : '';
        return `<p style="margin:8px 0 8px"><a href="${esc(url)}" style="display:inline-block;background:${C.secondary};color:#ffffff;text-decoration:none;font-weight:600;font-size:15px;padding:12px 22px;border-radius:8px">Entrar al taller</a></p>
<p style="margin:0 0 12px;font-size:13px;color:${C.muted};word-break:break-all">${richLine(url)}</p>${details}`;
      }
    }
  }).join('\n');

  return `<!DOCTYPE html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(heading)}</title></head>
<body style="margin:0;padding:0;background:${C.bg};font-family:Inter,Segoe UI,Helvetica,Arial,sans-serif">
<span style="display:none;max-height:0;overflow:hidden;opacity:0">${esc(preheader)}</span>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${C.bg}"><tr><td align="center" style="padding:28px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:14px;overflow:hidden;border:1px solid ${C.border}">
<tr><td style="background:#ffffff;padding:18px 24px 14px;border-bottom:4px solid ${C.secondary}">
<a href="${esc(ctx.siteUrl)}" style="text-decoration:none"><img src="${esc(ctx.siteUrl)}/email-logo.png" width="204" height="48" alt="Museo Bioacústico" style="display:block;border:0;width:204px;height:48px;font-size:20px;font-weight:700;color:${C.primary}"></a>
</td></tr>
<tr><td style="padding:26px 24px 8px">
<h1 style="margin:0 0 18px;font-size:22px;line-height:1.3;color:${C.primary}">${esc(heading)}</h1>
${parts}
</td></tr>
<tr><td style="padding:16px 24px 22px;border-top:1px solid ${C.border};font-size:12px;line-height:1.5;color:${C.muted}">
Recibes este correo porque te inscribiste en «${esc(ctx.event.title)}». Para escribirnos, responde a este mensaje.<br>
Museo Bioacústico · Concepción, Chile · <a href="${esc(ctx.siteUrl)}" style="color:${C.muted}">museobioacustico.org</a>
</td></tr></table>
</td></tr></table>
</body></html>`;
}

function renderText(blocks: Block[], ctx: Ctx, heading: string): string {
  const out: string[] = [heading, ''];
  for (const b of blocks) {
    switch (b.t) {
      case 'p':
      case 'small':
        out.push(b.text, '');
        break;
      case 'button':
        out.push(`${b.label}: ${b.url}`, '');
        break;
      case 'event':
        out.push(ctx.event.title, formatEventWhen(ctx.event), ctx.event.location_label || 'En línea', '');
        break;
      case 'join':
        if (ctx.priv?.join_url) {
          out.push(`Enlace de acceso: ${ctx.priv.join_url}`);
          if (ctx.priv.join_details) out.push(ctx.priv.join_details);
          out.push('');
        } else {
          out.push('Te enviaremos el enlace de acceso antes del taller.', '');
        }
        break;
    }
  }
  out.push('--', `Recibes este correo porque te inscribiste en «${ctx.event.title}». Para escribirnos, responde a este mensaje.`,
    `Museo Bioacústico · Concepción, Chile · ${ctx.siteUrl}`);
  return out.join('\n');
}

// Placeholders an admin can use in a custom message.
function fillPlaceholders(text: string, ctx: Ctx): string {
  const map: Record<string, string> = {
    nombre: firstName(ctx.reg.name),
    nombre_completo: ctx.reg.name,
    taller: ctx.event.title,
    fecha: formatEventWhen(ctx.event),
    enlace_acceso: ctx.priv?.join_url || '(el enlace de acceso aún no está disponible)',
    mi_inscripcion: personalUrl(ctx),
  };
  return text.replace(/\{(\w+)\}/g, (m, k) => (k in map ? map[k] : m));
}

function calendarAttachment(ctx: Ctx) {
  const ics = buildIcs({ event: ctx.event, joinUrl: ctx.priv?.join_url || undefined, pageUrl: personalUrl(ctx) });
  return [{ filename: 'taller.ics', content: toBase64(ics) }];
}

export function compose(kind: Kind, ctx: Ctx): Omit<Outgoing, 'to'> {
  const name = firstName(ctx.reg.name);
  const manage = `Para ver tu inscripción o cancelarla: ${personalUrl(ctx)}`;
  const short = formatEventShort(ctx.event);
  let subject: string;
  let heading: string;
  let blocks: Block[];
  let attachments: Outgoing['attachments'];

  switch (kind) {
    case 'confirmation':
      subject = `Inscripción confirmada: ${ctx.event.title}`;
      heading = '¡Tu cupo está confirmado!';
      blocks = [
        { t: 'p', text: `Hola ${name}, gracias por inscribirte. Te esperamos en:` },
        { t: 'event' },
        { t: 'join' },
        { t: 'p', text: 'Adjuntamos una invitación para agregar el taller a tu calendario. Te enviaremos un recordatorio antes de empezar.' },
        { t: 'small', text: `Si al final no puedes participar, cancela tu inscripción para liberar el cupo: ${personalUrl(ctx)}` },
      ];
      attachments = calendarAttachment(ctx);
      break;

    case 'waitlisted':
      subject = `Lista de espera: ${ctx.event.title}`;
      heading = 'Estás en la lista de espera';
      blocks = [
        { t: 'p', text: `Hola ${name}, el taller está completo, así que quedaste en la lista de espera.` },
        { t: 'event' },
        { t: 'p', text: 'Si se libera un cupo, tu inscripción se confirmará automáticamente y te enviaremos un correo con el enlace de acceso.' },
        { t: 'small', text: manage },
      ];
      break;

    case 'promoted':
      subject = `Se liberó un cupo: ${ctx.event.title}`;
      heading = '¡Se liberó un cupo para ti!';
      blocks = [
        { t: 'p', text: `Hola ${name}, buenas noticias: tu inscripción pasó de la lista de espera a confirmada.` },
        { t: 'event' },
        { t: 'join' },
        { t: 'p', text: 'Adjuntamos una invitación para agregar el taller a tu calendario.' },
        { t: 'small', text: `Si no puedes participar, cancela tu inscripción para dar el cupo a otra persona: ${personalUrl(ctx)}` },
      ];
      attachments = calendarAttachment(ctx);
      break;

    case 'reminder_24h':
    case 'reminder':
      subject = `Recordatorio: ${ctx.event.title} · ${short}`;
      heading = 'Recordatorio de tu taller';
      blocks = [
        { t: 'p', text: `Hola ${name}, te recordamos que tienes un cupo en:` },
        { t: 'event' },
        { t: 'join' },
        { t: 'small', text: `Si ya no puedes participar, cancela tu inscripción para liberar el cupo: ${personalUrl(ctx)}` },
      ];
      break;

    case 'reminder_1h':
      subject = `Comienza en 1 hora: ${ctx.event.title}`;
      heading = 'El taller comienza en una hora';
      blocks = [
        { t: 'p', text: `Hola ${name}, nos vemos pronto.` },
        { t: 'event' },
        { t: 'join' },
        { t: 'small', text: 'Te recomendamos entrar unos minutos antes para revisar tu audio y conexión.' },
      ];
      break;

    case 'join_link':
      subject = `Enlace de acceso: ${ctx.event.title}`;
      heading = 'Tu enlace para entrar al taller';
      blocks = [
        { t: 'p', text: `Hola ${name}, este es el enlace para participar:` },
        { t: 'event' },
        { t: 'join' },
        { t: 'small', text: manage },
      ];
      break;

    case 'cancelled':
      subject = `Inscripción cancelada: ${ctx.event.title}`;
      heading = 'Tu inscripción fue cancelada';
      blocks = [
        { t: 'p', text: `Hola ${name}, cancelamos tu inscripción en:` },
        { t: 'event' },
        { t: 'p', text: `Si fue un error, puedes volver a inscribirte mientras queden cupos: ${eventUrl(ctx)}` },
      ];
      break;

    case 'custom': {
      const c = ctx.custom!;
      subject = fillPlaceholders(c.subject, ctx);
      heading = subject;
      const paragraphs = fillPlaceholders(c.body, ctx).split(/\n\s*\n/).map(s => s.trim()).filter(Boolean);
      blocks = [
        ...paragraphs.map(text => ({ t: 'p', text }) as Block),
        { t: 'event' },
        { t: 'small', text: manage },
      ];
      break;
    }
  }

  if (ctx.test) {
    blocks.unshift({
      t: 'small',
      text: 'PRUEBA: así verán este correo las personas inscritas. Los datos son de ejemplo, así que el enlace a la inscripción no funciona en esta prueba.',
    });
  }

  return {
    subject,
    html: renderHtml(blocks, ctx, heading, subject),
    text: renderText(blocks, ctx, heading),
    ...(attachments ? { attachments } : {}),
  };
}
