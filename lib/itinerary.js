// The Itinerary tab and its download share one filter, so what is on screen is exactly what ends up in the file.
// Not a 'use server' file: nothing here is callable from the browser.
import { db } from '@/lib/db.js';
import { isUuid } from '@/lib/format.js';

export const ITINERARY_TYPES = ['pickup', 'transfer', 'flight', 'hotel', 'meal', 'session', 'other'];

// Quick picks for the person you are about to send the file to.
export const VENDOR_PICKS = [
  { key: 'cab', label: 'Cab vendor', types: ['pickup', 'transfer'] },
  { key: 'hotel', label: 'Hotel', types: ['hotel'] },
  { key: 'caterer', label: 'Caterer', types: ['meal'] },
  { key: 'airline', label: 'Flights', types: ['flight'] },
];

const first = (v) => (Array.isArray(v) ? v[0] : v);
const all = (v) => (v == null ? [] : Array.isArray(v) ? v : [v]);
const isDay = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;

// Reads the filter out of the page address (or the download address). Anything odd is ignored, never an error.
// sp is a plain object, as Next gives for searchParams, so a type can appear more than once.
export function readFilter(sp = {}) {
  const types = [...new Set(all(sp.type).flatMap((t) => String(t).split(',')).map((t) => t.trim()).filter((t) => ITINERARY_TYPES.includes(t)))];
  let from = String(first(sp.from) || '').trim();
  let to = String(first(sp.to) || '').trim();
  if (!isDay(from)) from = '';
  if (!isDay(to)) to = '';
  if (from && to && from > to) [from, to] = [to, from];
  const forRaw = String(first(sp.for) || '').trim();
  const forWho = ['everyone', 'guests'].includes(forRaw) || isUuid(forRaw) ? forRaw : '';
  return { types, from, to, forWho, q: String(first(sp.q) || '').trim().slice(0, 120) };
}

export const filterActive = (f) => Boolean(f.types.length || f.from || f.to || f.forWho || f.q);

// The address part for a link that keeps this filter: ?type=pickup&type=transfer&from=...
export function filterQuery(f, extra = {}) {
  const p = new URLSearchParams();
  for (const t of f.types) p.append('type', t);
  if (f.from) p.set('from', f.from);
  if (f.to) p.set('to', f.to);
  if (f.forWho) p.set('for', f.forWho);
  if (f.q) p.set('q', f.q);
  for (const [k, v] of Object.entries(extra)) p.set(k, v);
  return p.toString();
}

// The items of an event that match the filter, soonest first. Dates are days in the event's own time zone.
export async function itineraryItems(event, f) {
  const args = [event.id];
  const where = ['i.event_id = $1'];
  const arg = (v) => { args.push(v); return `$${args.length}`; };
  if (f.types.length) where.push(`i.type in (${f.types.map((t) => arg(t)).join(', ')})`);
  if (f.from) where.push(`(i.starts_at at time zone ${arg(event.timezone || 'Asia/Kolkata')})::date >= ${arg(f.from)}::date`);
  if (f.to) where.push(`(i.starts_at at time zone ${arg(event.timezone || 'Asia/Kolkata')})::date <= ${arg(f.to)}::date`);
  if (f.forWho === 'everyone') where.push('i.user_id is null and i.guest_id is null and i.group_id is null');
  else if (f.forWho === 'guests') where.push('(i.user_id is not null or i.guest_id is not null)');
  else if (f.forWho) where.push(`i.group_id = ${arg(f.forWho)}`);
  if (f.q) where.push(`strpos(lower(coalesce(pg.full_name, u.full_name, '')), lower(${arg(f.q)})) > 0`);
  return db.rows(
    `select i.*, coalesce(pg.full_name, u.full_name) as guest, pg.side as guest_side, g.name as group_name from itinerary_items i
       left join users u on u.id = i.user_id left join guests pg on pg.id = i.guest_id left join event_groups g on g.id = i.group_id
      where ${where.join(' and ')}
      order by i.starts_at nulls last, i.created_at`,
    args
  );
}

export const forWho = (i) => (i.user_id || i.guest_id ? `${i.guest || 'One guest'}${i.guest_side === 'host' ? ' (host)' : ''}` : i.group_id ? `Group: ${i.group_name}` : 'Everyone');

const day = (d, tz) => new Date(d).toLocaleDateString('en-IN', { timeZone: tz, weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }).replace(/,\s(\d{4})$/, ' $1');
const clock = (d, tz) => new Date(d).toLocaleTimeString('en-IN', { timeZone: tz, hour: 'numeric', minute: '2-digit', hour12: true }).replace(/\bam\b/i, 'AM').replace(/\bpm\b/i, 'PM');
const ymd = (d, tz) => new Date(d).toLocaleDateString('sv-SE', { timeZone: tz });
// The same date and time wording is used by every file in lib/exports.js.
export { day as fmtDay, clock as fmtClock, ymd as fmtYmd };

export const EXPORT_COLUMNS = ['No.', 'Date', 'Starts', 'Ends', 'Type', 'Title', 'Where', 'For', 'Notes'];

// One line of the file per item, in the event's time zone. The end shows its date only when it falls on another day.
export function exportRows(items, tz = 'Asia/Kolkata') {
  return items.map((i, n) => {
    const sameDay = i.starts_at && i.ends_at && ymd(i.starts_at, tz) === ymd(i.ends_at, tz);
    const ends = !i.ends_at ? '' : !i.starts_at || sameDay ? clock(i.ends_at, tz) : `${day(i.ends_at, tz)} ${clock(i.ends_at, tz)}`;
    return [n + 1, i.starts_at ? day(i.starts_at, tz) : '', i.starts_at ? clock(i.starts_at, tz) : '', ends, i.type, i.title, i.location || '', forWho(i), i.notes || ''];
  });
}

// "Cab vendor: pickup, transfer. 12 Dec 2026 to 14 Dec 2026. Everyone" - printed at the top of the Excel file and stored in the audit log.
export function describeFilter(f, groups = []) {
  const parts = [];
  if (f.types.length) parts.push(`Types: ${f.types.join(', ')}`);
  if (f.from || f.to) parts.push(f.from && f.to ? (f.from === f.to ? `Day: ${f.from}` : `Dates: ${f.from} to ${f.to}`) : f.from ? `From ${f.from}` : `Until ${f.to}`);
  if (f.forWho === 'everyone') parts.push('For: everyone');
  else if (f.forWho === 'guests') parts.push('For: individual guests and hosts');
  else if (f.forWho) parts.push(`For: group ${(groups.find((g) => g.id === f.forWho) || {}).name || ''}`.trim());
  if (f.q) parts.push(`Guest or host: ${f.q}`);
  return parts.length ? parts.join('. ') : 'Everything in the schedule';
}

// A file name that is safe on every system: letters, digits and dashes only.
export function exportFileName(event, f, ext) {
  const bit = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  const parts = [event.slug, 'itinerary'];
  if (f.types.length) parts.push(f.types.join('-'));
  if (f.from || f.to) parts.push(f.from && f.to && f.from !== f.to ? `${f.from}-to-${f.to}` : f.from || f.to);
  if (f.forWho === 'everyone') parts.push('everyone');
  else if (f.forWho === 'guests') parts.push('individuals');
  else if (f.forWho) parts.push('group');
  if (f.q) parts.push(bit(f.q));
  return `${parts.map(bit).filter(Boolean).join('-').slice(0, 120)}.${ext}`;
}
