// Event times are entered and shown in Indian Standard Time.
const TZ = 'Asia/Kolkata';
const OFFSET = '+05:30';

export function fmt(d, tz = TZ) {
  if (!d) return '';
  return new Date(d).toLocaleString('en-IN', { timeZone: tz, dateStyle: 'medium', timeStyle: 'short' });
}

// A date without the time, for example "18 Dec 2026".
export function fmtDate(d, tz = TZ) {
  if (!d) return '';
  return new Date(d).toLocaleDateString('en-IN', { timeZone: tz, dateStyle: 'medium' });
}

export function fmtDay(d, tz = TZ) {
  if (!d) return '';
  return new Date(d).toLocaleDateString('en-IN', { timeZone: tz, dateStyle: 'full' });
}

export function fmtTime(d, tz = TZ) {
  if (!d) return '';
  return new Date(d).toLocaleTimeString('en-IN', { timeZone: tz, timeStyle: 'short' });
}

// For <input type="datetime-local">
export function toInput(d) {
  if (!d) return '';
  return new Date(d).toLocaleString('sv-SE', { timeZone: TZ }).replace(' ', 'T').slice(0, 16);
}

// The earliest value a date picker inside an event should offer: the first day of the event, at 00:00 IST.
// Empty when the event has no start yet, or when the value already saved is earlier than that, so an old entry can still be saved as it is.
export function minFromEvent(startsAt, current = '') {
  if (!startsAt) return undefined;
  const min = `${toInput(startsAt).slice(0, 10)}T00:00`;
  const cur = String(current || '');
  return cur && cur < min ? undefined : min;
}

export function fromInput(s) {
  if (!s) return null;
  const d = new Date(`${s}:00${OFFSET}`);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export function slugify(s) {
  return String(s)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
}

// A cell that starts with = + - or @ can run as a formula when the file is opened in a spreadsheet, so it is made plain text
// (phone numbers and amounts, which only look like that, are left alone).
export function csvCell(v) {
  let s = v == null ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s) && !/^[+-]?[\d\s().-]+$/.test(s)) s = `'${s}`;
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export const isEmail = (s) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);
export const isUuid = (s) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(s));

// How an event is held. "online_url" is only shown to people who are registered.
export const FORMATS = [
  { key: 'offline', label: 'Offline (in person)' },
  { key: 'online', label: 'Online' },
  { key: 'hybrid', label: 'Hybrid (in person and online)' },
];
export const formatOf = (v) => (FORMATS.some((f) => f.key === v) ? v : 'offline');
export const formatLabel = (v) => FORMATS.find((f) => f.key === formatOf(v)).label;

// The "where" line shown for an event, worded to suit how it is held.
export function whereText(event, unknown = 'Venue to be announced') {
  const venue = String(event?.venue ?? '').trim();
  const f = formatOf(event?.format);
  if (f === 'online') return 'Online';
  if (f === 'hybrid') return `${venue || unknown}, and online`;
  return venue || unknown;
}

// The join link, only for events that have an online part.
export const joinLink = (event) => (formatOf(event?.format) === 'offline' ? '' : String(event?.online_url ?? '').trim());
