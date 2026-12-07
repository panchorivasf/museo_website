// iCalendar (.ics) file for one event. Shared by the Edge Functions (attached to
// confirmation emails) and the website ("Agregar al calendario").

import { eventEnd, eventStart } from './eventFormat.js';

function icsDate(d) {
  return d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
}

function escapeText(s) {
  return String(s ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n');
}

// Lines may not exceed 75 octets; continuation lines start with a space.
function fold(line) {
  const enc = new TextEncoder();
  const out = [];
  let cur = '';
  let bytes = 0;
  for (const ch of line) {
    const n = enc.encode(ch).length;
    if (bytes + n > (out.length ? 74 : 75)) {
      out.push(cur);
      cur = '';
      bytes = 0;
    }
    cur += ch;
    bytes += n;
  }
  out.push(cur);
  return out.join('\r\n ');
}

/**
 * @param {object} p
 * @param {{ id: string, title: string, summary?: string | null, starts_at: string, ends_at?: string | null, location_label?: string | null }} p.event
 * @param {string} [p.joinUrl]   video link, for confirmed registrants only
 * @param {string} [p.pageUrl]   the registrant's own page, or the public event page
 * @param {string} [p.description] extra text for the calendar entry
 */
export function buildIcs({ event, joinUrl, pageUrl, description }) {
  const desc = [
    description || event.summary || '',
    joinUrl ? `Enlace de acceso: ${joinUrl}` : '',
    pageUrl ? `Tu inscripción: ${pageUrl}` : '',
  ].filter(Boolean).join('\n\n');

  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Museo Bioacustico//Talleres//ES',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    // Same UID for every file about this event, so re-importing updates it.
    `UID:taller-${event.id}@museobioacustico.org`,
    `DTSTAMP:${icsDate(new Date())}`,
    `DTSTART:${icsDate(eventStart(event))}`,
    `DTEND:${icsDate(eventEnd(event))}`,
    `SUMMARY:${escapeText(event.title)}`,
    `DESCRIPTION:${escapeText(desc)}`,
    `LOCATION:${escapeText(joinUrl || event.location_label || 'En línea')}`,
    pageUrl ? `URL:${pageUrl}` : '',
    'ORGANIZER;CN=Museo Bioacústico:mailto:contacto@museobioacustico.org',
    'BEGIN:VALARM',
    'ACTION:DISPLAY',
    'DESCRIPTION:Recordatorio',
    'TRIGGER:-PT30M',
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
  ].filter(Boolean);

  return lines.map(fold).join('\r\n') + '\r\n';
}
