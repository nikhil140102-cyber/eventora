// Small helpers for the public event page (/e/<slug>). Nothing here touches the database.
import { KINDS } from '@/lib/features.js';
import { formatOf } from '@/lib/format.js';

const DAY = 86400000;

// Cover colours used when an event has no cover picture. The same event always gets the same one.
const PALETTES = [
  { a: '#4338ca', b: '#7c3aed', c: '#f26b3a' }, // indigo to violet, spark orange
  { a: '#0f766e', b: '#2563eb', c: '#f59e0b' }, // teal to blue, amber
  { a: '#be185d', b: '#7c3aed', c: '#fb923c' }, // rose to violet, orange
  { a: '#1d4ed8', b: '#0891b2', c: '#f472b6' }, // blue to cyan, pink
  { a: '#b45309', b: '#be123c', c: '#fbbf24' }, // amber to crimson, gold
  { a: '#166534', b: '#0d9488', c: '#facc15' }, // green to teal, yellow
];

export function paletteFor(seed) {
  let h = 0;
  for (const ch of String(seed ?? '')) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return PALETTES[h % PALETTES.length];
}

export function kindLabel(event) {
  if (event.kind === 'other') return String(event.kind_other ?? '').trim() || 'Event';
  return (KINDS.find((k) => k.key === event.kind) || { label: 'Event' }).label.replace(/\s*\(.*\)\s*$/, '');
}

export const formatBadge = (event) => ({ offline: 'In person', online: 'Online', hybrid: 'In person + online' })[formatOf(event.format)];

const part = (d, tz, opts) => new Date(d).toLocaleString('en-IN', { timeZone: tz, ...opts });

// "Fri, 12 Dec 2026" for one day, "12 – 13 Dec 2026" for a range inside a month, otherwise both dates in full.
export function dateText(event) {
  if (!event.starts_at) return { big: 'Date to be announced', small: '' };
  const tz = event.timezone || 'Asia/Kolkata';
  const dayKey = (d) => part(d, tz, { year: 'numeric', month: '2-digit', day: '2-digit' });
  const start = new Date(event.starts_at);
  const end = event.ends_at ? new Date(event.ends_at) : null;
  const one = (d) => part(d, tz, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
  let big = one(start);
  if (end && dayKey(end) !== dayKey(start)) {
    const sameMonth = part(start, tz, { month: 'numeric', year: 'numeric' }) === part(end, tz, { month: 'numeric', year: 'numeric' });
    big = sameMonth
      ? `${part(start, tz, { day: 'numeric' })} – ${part(end, tz, { day: 'numeric', month: 'short', year: 'numeric' })}`
      : `${part(start, tz, { day: 'numeric', month: 'short' })} – ${part(end, tz, { day: 'numeric', month: 'short', year: 'numeric' })}`;
  }
  const time = (d) => part(d, tz, { hour: 'numeric', minute: '2-digit', hour12: true }).toUpperCase();
  const small = end && dayKey(end) === dayKey(start) ? `${time(start)} – ${time(end)} IST` : `${time(start)} IST`;
  return { big, small };
}

// Words for how close the event is.
export function countdown(event, now = Date.now()) {
  if (!event.starts_at) return null;
  const start = new Date(event.starts_at).getTime();
  const end = event.ends_at ? new Date(event.ends_at).getTime() : start + 6 * 3600000;
  if (now > end) return { text: 'This event has taken place', past: true };
  if (now >= start) return { text: 'Happening now', live: true };
  const days = Math.ceil((start - now) / DAY);
  if (days <= 1) return { text: 'Starts within a day', soon: true };
  if (days < 60) return { text: `Starts in ${days} days`, soon: days <= 7 };
  return { text: `Starts in ${Math.round(days / 30)} months` };
}

// Seats left, or null when no limit was set.
export function seatInfo(capacity, taken) {
  const cap = Number(capacity);
  if (!Number.isInteger(cap) || cap <= 0) return null;
  const left = Math.max(0, cap - Number(taken || 0));
  return { cap, left, pct: Math.min(100, Math.round((Number(taken || 0) / cap) * 100)), few: left > 0 && left <= Math.max(5, Math.ceil(cap * 0.15)) };
}

// Turns the agenda text ("10:00  Registration and coffee", one line each) into rows for a timeline.
// A line without a time becomes a heading (for example "Day 2"). A trailing "(Name)" becomes the second line.
const TIME = /^\s*(\d{1,2}(?:[:.]\d{2})?\s?(?:[ap]\.?m\.?)?(?:\s?[-–—]\s?\d{1,2}(?:[:.]\d{2})?\s?(?:[ap]\.?m\.?)?)?)\s*[-–—:|]?\s+(.+)$/i;
export function parseAgenda(text) {
  const rows = [];
  for (const raw of String(text ?? '').split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    const m = line.match(TIME);
    if (m && /\d[:.]\d{2}|\d\s?[ap]\.?m/i.test(m[1])) {
      let title = m[2].trim();
      let who = '';
      const p = title.match(/^(.*\S)\s*\(([^()]{2,80})\)\s*$/);
      if (p) { title = p[1]; who = p[2]; }
      rows.push({ time: m[1].trim(), title, who });
    } else {
      rows.push({ heading: line.replace(/[:\s]+$/, '') });
    }
  }
  return rows;
}

const stamp = (d) => new Date(d).toISOString().replace(/[-:]|\.\d{3}/g, '');

// "Add to Google Calendar" link. Needs a start time.
export function calendarLink(event, where) {
  if (!event.starts_at) return '';
  const start = new Date(event.starts_at);
  const end = event.ends_at ? new Date(event.ends_at) : new Date(start.getTime() + 2 * 3600000);
  const q = new URLSearchParams({
    action: 'TEMPLATE',
    text: event.title,
    dates: `${stamp(start)}/${stamp(end)}`,
    details: String(event.description ?? '').slice(0, 600),
    location: where || '',
  });
  return `https://calendar.google.com/calendar/render?${q.toString()}`;
}

export const mapsLink = (venue) => (venue ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(venue)}` : '');

// What can be a hero picture: a link that starts with https, one of the sample pictures that ship with the app, or a picture uploaded for this event.
export const SAMPLE_HEROES = [
  { key: 'conference', name: 'Conference', note: 'Stage lights in indigo and violet', url: '/hero/sample-conference.jpg' },
  { key: 'celebration', name: 'Celebration', note: 'Warm sunset glow with sparkle', url: '/hero/sample-celebration.jpg' },
  { key: 'resort', name: 'Resort and offsite', note: 'Teal hills and a rising sun', url: '/hero/sample-resort.jpg' },
];
export const HERO_SIZE = { w: 1920, h: 800, minW: 1200, minH: 500, maxMB: 3 };
export const isOwnCover = (url) => /^\/e\/[a-z0-9-]+\/cover\?v=\d+$/.test(String(url ?? ''));
export const isSampleCover = (url) => SAMPLE_HEROES.some((x) => x.url === url);
export const coverOf = (event) => {
  const u = String(event.cover_url ?? '');
  return /^https:\/\/\S+$/i.test(u) || isSampleCover(u) || isOwnCover(u) ? u : '';
};
// The same, with the site address in front when it is one of our own pictures (link previews need a full address).
export const coverAbs = (event) => {
  const u = coverOf(event);
  return u.startsWith('/') ? `${(process.env.APP_URL || 'http://localhost:3000').replace(/\/$/, '')}${u}` : u;
};
