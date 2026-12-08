import { joinLink, whereText } from './format.js';

// A calendar invite (.ics) for an event, so a guest can block the time with one click.

const esc = (s) => String(s || '').replace(/\\/g, '\\\\').replace(/;/g, '\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
const stamp = (d) => new Date(d).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');

// Lines longer than 75 characters are folded, as the format requires.
function fold(line) {
  const out = [];
  let rest = line;
  while (rest.length > 74) {
    out.push(rest.slice(0, 74));
    rest = ' ' + rest.slice(74);
  }
  out.push(rest);
  return out.join('\r\n');
}

// Returns { filename, text } or null when the event has no start time yet.
export function buildInvite(event, { url = '' } = {}) {
  if (!event.starts_at) return null;
  const start = new Date(event.starts_at);
  const end = event.ends_at ? new Date(event.ends_at) : new Date(start.getTime() + 2 * 3600 * 1000);
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Eventora//Events//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${event.id}@eventora.example`,
    `DTSTAMP:${stamp(new Date())}`,
    `DTSTART:${stamp(start)}`,
    `DTEND:${stamp(end)}`,
    `SUMMARY:${esc(event.title)}`,
    `LOCATION:${esc(whereText(event, ''))}`,
    ...(joinLink(event) ? [`URL:${joinLink(event)}`] : []),
    `DESCRIPTION:${esc([url ? `Your itinerary and details: ${url}` : event.description, joinLink(event) ? `Join online: ${joinLink(event)}` : ''].filter(Boolean).join('\n'))}`,
    'STATUS:CONFIRMED',
    'END:VEVENT',
    'END:VCALENDAR',
  ];
  return { filename: `${event.slug}.ics`, text: lines.map(fold).join('\r\n') + '\r\n' };
}
