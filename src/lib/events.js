import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/api/supabaseClient';
import { buildIcs } from '../../supabase/functions/_shared/ics.js';
import { eventIsOver } from '../../supabase/functions/_shared/eventFormat.js';

export {
  eventStart, eventEnd, eventIsOver, formatEventWhen, formatEventShort,
} from '../../supabase/functions/_shared/eventFormat.js';

/** Seats taken and left: { capacity, confirmed, waitlisted, spots_left } or null. */
export function useAvailability(eventId) {
  return useQuery({
    queryKey: ['event-availability', eventId],
    enabled: !!eventId,
    queryFn: async () => {
      const { data } = await supabase.rpc('event_availability', { p_event_id: eventId });
      return data?.[0] ?? null;
    },
  });
}

/** Whether a visitor can register right now, and how to say it. */
export function registrationState(event, availability) {
  if (eventIsOver(event)) return { key: 'over', label: 'Realizado' };
  const closed = !event.registration_open
    || (event.registration_closes_at && new Date() > new Date(event.registration_closes_at));
  if (closed) return { key: 'closed', label: 'Inscripciones cerradas' };
  if (availability && availability.spots_left === 0) {
    return event.waitlist_enabled
      ? { key: 'waitlist', label: 'Completo · lista de espera' }
      : { key: 'full', label: 'Completo' };
  }
  return { key: 'open', label: 'Inscripciones abiertas' };
}

export const DEFAULT_TZ = 'America/Santiago';

export const TIMEZONES = [
  { value: 'America/Santiago', label: 'Chile continental' },
  { value: 'Pacific/Easter', label: 'Isla de Pascua' },
  { value: 'America/Punta_Arenas', label: 'Magallanes' },
  { value: 'America/Argentina/Buenos_Aires', label: 'Argentina' },
  { value: 'America/Lima', label: 'Perú / Colombia / Ecuador' },
  { value: 'America/Mexico_City', label: 'México' },
  { value: 'Europe/Madrid', label: 'España' },
  { value: 'UTC', label: 'UTC' },
];

/** Columns of events that visitors may see. */
export const PUBLIC_EVENT_COLUMNS =
  'id, slug, title, summary, description, cover_image_url, starts_at, ends_at, timezone, location_label, capacity, waitlist_enabled, registration_open, registration_closes_at, ask_institution, ask_country';

const ERRORS = {
  event_full: 'El taller está completo.',
  registration_closed: 'Las inscripciones para este taller están cerradas.',
  event_not_found: 'No encontramos este taller.',
  not_found: 'No encontramos esta inscripción. Revisa que el enlace esté completo.',
  event_over: 'El taller ya terminó.',
  consent_required: 'Debes aceptar el uso de tus datos para inscribirte.',
  captcha_failed: 'No pudimos verificar que no eres un robot. Intenta de nuevo.',
  invalid: 'Revisa los datos del formulario.',
  unauthorized: 'Tu sesión expiró. Vuelve a iniciar sesión.',
  forbidden: 'Tu cuenta no tiene permisos de administración.',
  no_recipients: 'No hay destinatarios seleccionados.',
  too_many_recipients: 'Demasiados destinatarios para un envío.',
};

export function errorMessage(err) {
  return ERRORS[err?.code] || err?.message || 'Algo salió mal. Intenta de nuevo.';
}

/**
 * Calls an Edge Function and returns its JSON. On failure throws an Error whose
 * `code` is the function's error code (see ERRORS) and `details` its full body.
 */
export async function callFunction(name, body) {
  const { data, error } = await supabase.functions.invoke(name, { body });
  if (!error) return data;
  let payload = null;
  try {
    payload = await error.context?.json?.();
  } catch {
    payload = null;
  }
  const text = payload?.error === 'server_error'
    ? `Error del servidor${payload.detail ? `: ${payload.detail}` : ''}`
    : ERRORS[payload?.error] || payload?.error || error.message;
  const e = new Error(text);
  e.code = payload?.error;
  e.details = payload;
  throw e;
}

export function downloadIcs(event, { joinUrl, pageUrl } = {}) {
  const ics = buildIcs({ event, joinUrl, pageUrl: pageUrl || `${window.location.origin}/talleres/${event.slug}` });
  const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${event.slug || 'taller'}.ics`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function visitorTimeZone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {
    return DEFAULT_TZ;
  }
}

// Visitors can see the description as plain paragraphs.
export function paragraphs(text) {
  return String(text || '').split(/\n\s*\n/).map(s => s.trim()).filter(Boolean);
}

export function slugify(s) {
  return String(s || '')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
}

// --- Wall-clock time in an event's zone <-> UTC, for <input type="datetime-local">.

function zoneOffsetMs(utcMs, timeZone) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone, hourCycle: 'h23',
      year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit',
    }).formatToParts(new Date(utcMs)).map(p => [p.type, p.value]),
  );
  const asUtc = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second);
  return asUtc - Math.floor(utcMs / 1000) * 1000;
}

/** "2027-01-14T10:00" read in `timeZone` → ISO string in UTC. */
export function zonedInputToIso(value, timeZone) {
  if (!value) return null;
  const [d, t] = value.split('T');
  const [y, m, day] = d.split('-').map(Number);
  const [hh, mm] = (t || '00:00').split(':').map(Number);
  const wall = Date.UTC(y, m - 1, day, hh, mm);
  let utc = wall - zoneOffsetMs(wall, timeZone);
  // Second pass for the hours around a daylight-saving change.
  utc = wall - zoneOffsetMs(utc, timeZone);
  return new Date(utc).toISOString();
}

/** ISO string → "2027-01-14T10:00" as the clock reads in `timeZone`. */
export function isoToZonedInput(iso, timeZone) {
  if (!iso) return '';
  const ms = Date.parse(iso);
  const local = new Date(ms + zoneOffsetMs(ms, timeZone));
  return local.toISOString().slice(0, 16);
}

export function csvDownload(filename, rows) {
  const esc = (v) => {
    const s = v == null ? '' : String(v);
    return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const csv = rows.map(r => r.map(esc).join(',')).join('\r\n');
  // BOM so Excel opens accents correctly.
  const blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
