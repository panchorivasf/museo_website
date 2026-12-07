// Shared by the Edge Functions (Deno) and the website (Vite), so an event's date
// reads the same in the emails, the calendar file and the event page.

const DEFAULT_TZ = 'America/Santiago';
const DEFAULT_LENGTH_MS = 2 * 60 * 60 * 1000;

/** @param {{ starts_at: string, ends_at?: string | null }} event */
export function eventStart(event) {
  return new Date(event.starts_at);
}

/** End time; events without one are taken to last two hours. */
export function eventEnd(event) {
  return event.ends_at
    ? new Date(event.ends_at)
    : new Date(new Date(event.starts_at).getTime() + DEFAULT_LENGTH_MS);
}

/** True once the event has finished. */
export function eventIsOver(event, now = new Date()) {
  return now >= eventEnd(event);
}

function capitalize(s) {
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : s;
}

function zoneName(date, timeZone, locale) {
  const part = new Intl.DateTimeFormat(locale, { timeZone, timeZoneName: 'short' })
    .formatToParts(date)
    .find(p => p.type === 'timeZoneName');
  return part ? part.value : timeZone;
}

/**
 * "Jueves, 15 de enero de 2027, 10:00–12:00 (hora de Chile, GMT-3)".
 * @param {{ starts_at: string, ends_at?: string | null, timezone?: string | null }} event
 * @param {{ timeZone?: string, locale?: string, withZone?: boolean }} [opts]
 */
export function formatEventWhen(event, opts = {}) {
  const timeZone = opts.timeZone || event.timezone || DEFAULT_TZ;
  const locale = opts.locale || 'es-CL';
  const start = eventStart(event);

  const dayFmt = new Intl.DateTimeFormat(locale, {
    timeZone, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
  });
  const timeFmt = new Intl.DateTimeFormat(locale, {
    timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  });

  let s = `${capitalize(dayFmt.format(start))}, ${timeFmt.format(start)}`;
  if (event.ends_at) {
    const end = new Date(event.ends_at);
    s += dayFmt.format(end) === dayFmt.format(start)
      ? `–${timeFmt.format(end)}`
      : ` – ${dayFmt.format(end)}, ${timeFmt.format(end)}`;
  }
  if (opts.withZone !== false) {
    const zone = zoneName(start, timeZone, locale);
    s += timeZone === DEFAULT_TZ ? ` (hora de Chile, ${zone})` : ` (${zone})`;
  }
  return s;
}

/** "15 ene 2027, 10:00" for subjects and tables. */
export function formatEventShort(event, opts = {}) {
  const timeZone = opts.timeZone || event.timezone || DEFAULT_TZ;
  return new Intl.DateTimeFormat(opts.locale || 'es-CL', {
    timeZone, day: 'numeric', month: 'short', year: 'numeric',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).format(eventStart(event));
}
