// Downloads for the Itinerary area: the schedule, the cab, flight and stay lists, the meals, and one workbook with all of them.
// Each part has its own filter (read from the page address, so the page and the file always agree) and its own columns.
// Not a 'use server' file: nothing here is callable from the browser.
import { db } from '@/lib/db.js';
import { fmt } from '@/lib/format.js';
import { DIET_LABEL } from '@/lib/formfields.js';
import {
  EXPORT_COLUMNS as SCHEDULE_COLUMNS, describeFilter as describeSchedule, exportFileName as scheduleFileName, exportRows as scheduleRows,
  fmtClock, fmtDay, fmtYmd, itineraryItems, readFilter as readSchedule,
} from '@/lib/itinerary.js';

import { BOOKING_STATUS, statusLabel } from '@/lib/bookstatus.js';
export { BOOKING_STATUS };
export const MEAL_TYPES = ['Breakfast', 'Lunch', 'High tea', 'Cocktails', 'Dinner', 'Snacks', 'Other'];

// key, name on the page, the permission the tab needs, the module that has to be on, and how the audit log names the file.
export const PARTS = [
  { key: 'schedule', label: 'Schedule', perm: 'itinerary.manage', module: 'itinerary', said: 'itinerary' },
  { key: 'cab', label: 'Cab', perm: 'travel.manage', module: 'cab', said: 'cab list' },
  { key: 'flight', label: 'Flight', perm: 'travel.manage', module: 'flight', said: 'flight list' },
  { key: 'hotel', label: 'Stay and hotel', perm: 'travel.manage', module: 'hotel', said: 'stay and hotel list' },
  { key: 'meals', label: 'Meals', perm: 'itinerary.manage', module: 'meals', said: 'meals list' },
];
export const partOf = (k) => PARTS.find((p) => p.key === k) || null;

const first = (v) => (Array.isArray(v) ? v[0] : v);
const all = (v) => (v == null ? [] : Array.isArray(v) ? v : [v]);
const isDay = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;
const listOf = (v, allowed) => [...new Set(all(v).flatMap((t) => String(t).split(',')).map((t) => t.trim()).filter((t) => allowed.includes(t)))];
function dates(sp) {
  let from = String(first(sp.from) || '').trim(); let to = String(first(sp.to) || '').trim();
  if (!isDay(from)) from = '';
  if (!isDay(to)) to = '';
  if (from && to && from > to) [from, to] = [to, from];
  return { from, to };
}
// "starts on a day from..to" in the event's own time zone, pushed onto a where-list.
function dayRange(where, arg, col, tz, f) {
  if (f.from) where.push(`(${col} at time zone ${arg(tz)})::date >= ${arg(f.from)}::date`);
  if (f.to) where.push(`(${col} at time zone ${arg(tz)})::date <= ${arg(f.to)}::date`);
}
// ?status=booked&status=changed&from=... : a list becomes one pair per value, an empty value is left out.
function queryOf(pairs) {
  const p = new URLSearchParams();
  for (const [k, v] of pairs) {
    if (Array.isArray(v)) v.forEach((x) => p.append(k, x));
    else if (v) p.set(k, v);
  }
  return p.toString();
}

/* ---------- Cab, flight and stay bookings ---------- */

export function readTripFilter(sp = {}) {
  const side = String(first(sp.side) || '');
  return { statuses: listOf(sp.status, BOOKING_STATUS), ...dates(sp), side: side === 'guest' || side === 'host' ? side : '', provider: String(first(sp.provider) || '').trim().slice(0, 80), q: String(first(sp.q) || '').trim().slice(0, 120) };
}
export const tripActive = (f) => Boolean(f.statuses.length || f.from || f.to || f.side || f.provider || f.q);
export const tripQuery = (f, extra = {}) => queryOf([['status', f.statuses], ['from', f.from], ['to', f.to], ['side', f.side], ['provider', f.provider], ['q', f.q], ...Object.entries(extra)]);

const ALL_KINDS = ['cab', 'flight', 'hotel'];
// The bookings of one kind that match the filter. order 'time' (the files) is soonest first; 'person' (the page) groups each guest's bookings.
export async function tripItems(event, kind, f, order = 'time') {
  // kind 'all' is every cab, flight and stay entry together (the All button on the Itinerary page).
  const args = [event.id, kind === 'all' ? ALL_KINDS : kind];
  const where = ['b.event_id = $1', kind === 'all' ? 'b.kind = any($2::text[])' : 'b.kind = $2'];
  const arg = (v) => { args.push(v); return `$${args.length}`; };
  if (f.statuses.length) where.push(`b.status in (${f.statuses.map((s) => arg(s)).join(', ')})`);
  dayRange(where, arg, 'b.starts_at', event.timezone || 'Asia/Kolkata', f);
  if (f.side === 'host') where.push("g.side = 'host'");
  if (f.side === 'guest') where.push("coalesce(g.side, 'guest') <> 'host'");
  if (f.provider) where.push(`lower(trim(b.provider)) = lower(trim(${arg(f.provider)}))`);
  if (f.q) where.push(`strpos(lower(coalesce(g.full_name, u.full_name, '')), lower(${arg(f.q)})) > 0`);
  const sort = order === 'person' ? 'lower(coalesce(g.full_name, u.full_name)), b.starts_at nulls last, b.created_at' : 'b.starts_at nulls last, lower(coalesce(g.full_name, u.full_name)), b.created_at';
  return db.rows(
    `select b.*, coalesce(g.full_name, u.full_name) as full_name, coalesce(g.email, u.email) as email, coalesce(g.phone, u.phone) as phone, g.side
       from travel_bookings b left join users u on u.id = b.user_id left join guests g on g.id = b.guest_id
      where ${where.join(' and ')}
      order by ${sort}`,
    args
  );
}
// Every provider named on a kind of booking, for the "Cab company" / "Airline" / "Hotel" pick list.
export async function tripProviders(event, kind) {
  const r = await db.rows(`select distinct trim(provider) as p from travel_bookings where event_id = $1 and ${kind === 'all' ? 'kind = any($2::text[])' : 'kind = $2'} and trim(provider) <> '' order by 1`, [event.id, kind === 'all' ? ALL_KINDS : kind]);
  return r.map((x) => x.p);
}

const who = (b) => `${b.full_name || b.email || ''}${b.side === 'host' ? ' (host)' : ''}`;
const dayAt = (d, tz) => (d ? fmtDay(d, tz) : '');
const timeAt = (d, tz) => (d ? fmtClock(d, tz) : '');
// A time on its own, or with its date when it is not the day it started.
const endAt = (s, e, tz) => (!e ? '' : !s || fmtYmd(s, tz) === fmtYmd(e, tz) ? fmtClock(e, tz) : `${fmtDay(e, tz)} ${fmtClock(e, tz)}`);

export const TRIP_COLUMNS = {
  cab: ['No.', 'Guest or host', 'Phone', 'Cab company', 'Booking no.', 'Pick up from', 'Drop at', 'Date', 'Pick-up time', 'Drop time', 'Driver', 'Driver phone', 'Vehicle no.', 'Status', 'Notes'],
  flight: ['No.', 'Guest or host', 'Phone', 'Airline', 'PNR', 'From city', 'To city', 'Departure date', 'Departure time', 'Arrival date', 'Arrival time', 'Flight no., seat, baggage', 'Status'],
  hotel: ['No.', 'Guest or host', 'Phone', 'Hotel', 'Booking reference', 'Check-in date', 'Check-in time', 'Check-out date', 'Check-out time', 'Nights', 'Occupancy', 'Address, room type', 'Status'],
};
export function tripRows(kind, items, tz = 'Asia/Kolkata') {
  return items.map((b, n) => {
    const base = [n + 1, who(b), b.phone || ''];
    if (kind === 'cab') return [...base, b.provider || '', b.reference || '', b.from_place || '', b.to_place || '', dayAt(b.starts_at, tz), timeAt(b.starts_at, tz), endAt(b.starts_at, b.ends_at, tz), b.driver_name || '', b.driver_phone || '', b.vehicle_no || '', statusLabel(b.status), b.details || ''];
    if (kind === 'flight') return [...base, b.provider || '', b.reference || '', b.from_place || '', b.to_place || '', dayAt(b.starts_at, tz), timeAt(b.starts_at, tz), dayAt(b.ends_at, tz), timeAt(b.ends_at, tz), b.details || '', statusLabel(b.status)];
    const nights = b.starts_at && b.ends_at ? Math.max(0, Math.round((Date.parse(`${fmtYmd(b.ends_at, tz)}T00:00:00Z`) - Date.parse(`${fmtYmd(b.starts_at, tz)}T00:00:00Z`)) / 86400000)) : '';
    return [...base, b.provider || '', b.reference || '', dayAt(b.starts_at, tz), timeAt(b.starts_at, tz), dayAt(b.ends_at, tz), timeAt(b.ends_at, tz), nights, b.occupancy || '', b.details || '', statusLabel(b.status)];
  });
}
const rangeText = (f) => (!f.from && !f.to ? '' : f.from && f.to ? (f.from === f.to ? `Day: ${f.from}` : `Dates: ${f.from} to ${f.to}`) : f.from ? `From ${f.from}` : `Until ${f.to}`);
export function describeTrip(f) {
  const p = [];
  if (f.statuses.length) p.push(`Status: ${f.statuses.join(', ')}`);
  const r = rangeText(f); if (r) p.push(r);
  if (f.side) p.push(f.side === 'host' ? 'Hosts only' : 'Guests only');
  if (f.provider) p.push(`Provider: ${f.provider}`);
  if (f.q) p.push(`Guest or host: ${f.q}`);
  return p.length ? p.join('. ') : 'Everything listed';
}

/* ---------- Meals ---------- */

export function readMealFilter(sp = {}) {
  const day = String(first(sp.day) || '').trim();
  const forRaw = String(first(sp.for) || '');
  return { meals: listOf(sp.meal, MEAL_TYPES), day: /^\d{1,2}$/.test(day) && Number(day) >= 1 && Number(day) <= 60 ? String(Number(day)) : '', ...dates(sp), forWho: forRaw === 'everyone' || forRaw === 'guests' ? forRaw : '', q: String(first(sp.q) || '').trim().slice(0, 120) };
}
export const mealActive = (f) => Boolean(f.meals.length || f.day || f.from || f.to || f.forWho || f.q);
export const mealQuery = (f, extra = {}) => queryOf([['meal', f.meals], ['day', f.day], ['from', f.from], ['to', f.to], ['for', f.forWho], ['q', f.q], ...Object.entries(extra)]);

export async function mealItems(event, f) {
  const args = [event.id];
  const where = ['m.event_id = $1'];
  const arg = (v) => { args.push(v); return `$${args.length}`; };
  if (f.meals.length) where.push(`m.meal in (${f.meals.map((s) => arg(s)).join(', ')})`);
  if (f.day) where.push(`m.day_no = ${arg(Number(f.day))}`);
  dayRange(where, arg, 'm.starts_at', event.timezone || 'Asia/Kolkata', f);
  if (f.forWho === 'everyone') where.push('m.guest_id is null');
  if (f.forWho === 'guests') where.push('m.guest_id is not null');
  if (f.q) where.push(`strpos(lower(coalesce(g.full_name, '')), lower(${arg(f.q)})) > 0`);
  return db.rows(
    `select m.*, g.full_name as guest_name, g.email as guest_email, g.side as guest_side from event_meals m left join guests g on g.id = m.guest_id
      where ${where.join(' and ')} order by m.day_no, m.starts_at nulls last, m.position`,
    args
  );
}
export const MEAL_COLUMNS = ['No.', 'Day', 'Meal', 'Date', 'Place', 'Menu', 'Dietary notes', 'Expected', 'For'];
export function mealRows(items, tz = 'Asia/Kolkata') {
  return items.map((m, n) => [n + 1, `Day ${m.day_no}`, m.meal, dayAt(m.starts_at, tz), m.place || '', m.menu || '', m.dietary || '', m.expected ?? '', m.guest_id ? `${m.guest_name || m.guest_email || 'One guest'}${m.guest_side === 'host' ? ' (host)' : ''}` : 'Everyone']);
}
export function describeMeals(f) {
  const p = [];
  if (f.meals.length) p.push(`Meals: ${f.meals.join(', ')}`);
  if (f.day) p.push(`Day ${f.day}`);
  const r = rangeText(f); if (r) p.push(r);
  if (f.forWho === 'everyone') p.push('For: everyone'); else if (f.forWho === 'guests') p.push('For: individual guests and hosts');
  if (f.q) p.push(`Guest or host: ${f.q}`);
  return p.length ? p.join('. ') : 'Everything listed';
}
// The caterer's second sheet: what each guest eats and any allergy. It is the same list the Meals tab summarises.
export const FOOD_COLUMNS = ['No.', 'Guest or host', 'Food', 'Allergy or note'];
export async function foodSheet(event) {
  const g = await db.rows('select full_name, side, diet, food_notes from guests where event_id = $1 order by lower(full_name)', [event.id]);
  const veg = g.filter((x) => x.diet === 'veg').length; const non = g.filter((x) => x.diet === 'nonveg').length;
  return {
    name: 'Food preferences', title: event.title, columns: FOOD_COLUMNS,
    about: `Veg ${veg}. Non-veg ${non}. Not told ${g.length - veg - non}. ${g.filter((x) => x.food_notes).length} with an allergy or food note.`,
    rows: g.map((x, i) => [i + 1, `${x.full_name}${x.side === 'host' ? ' (host)' : ''}`, DIET_LABEL[x.diet] || 'Not told', x.food_notes || '']),
  };
}

/* ---------- One part as a sheet, the Summary, the workbook ---------- */

const bit = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
const fileOf = (event, part, bits, ext) => `${[event.slug, part, ...bits].map(bit).filter(Boolean).join('-').slice(0, 120)}.${ext}`;
function tripFileBits(f) {
  const b = [...f.statuses];
  if (f.from || f.to) b.push(f.from && f.to && f.from !== f.to ? `${f.from}-to-${f.to}` : f.from || f.to);
  if (f.side) b.push(`${f.side}s`);
  if (f.provider) b.push(f.provider);
  if (f.q) b.push(f.q);
  return b;
}
function mealFileBits(f) {
  const b = [...f.meals];
  if (f.day) b.push(`day-${f.day}`);
  if (f.from || f.to) b.push(f.from && f.to && f.from !== f.to ? `${f.from}-to-${f.to}` : f.from || f.to);
  if (f.forWho === 'everyone') b.push('everyone'); else if (f.forWho === 'guests') b.push('individuals');
  if (f.q) b.push(f.q);
  return b;
}

// One part of the itinerary, cut by the filter in sp: { name, title, about, columns, rows, file(ext) }.
export async function partSheet(event, key, sp = {}) {
  const tz = event.timezone || 'Asia/Kolkata';
  if (key === 'schedule') {
    const f = readSchedule(sp);
    const [items, groups] = await Promise.all([itineraryItems(event, f), db.rows('select id, name from event_groups where event_id = $1', [event.id])]);
    return { name: 'Schedule', title: event.title, about: describeSchedule(f, groups), columns: SCHEDULE_COLUMNS, rows: scheduleRows(items, tz), file: (ext) => scheduleFileName(event, f, ext) };
  }
  if (key === 'meals') {
    const f = readMealFilter(sp);
    const items = await mealItems(event, f);
    return { name: 'Meals', title: event.title, about: describeMeals(f), columns: MEAL_COLUMNS, rows: mealRows(items, tz), file: (ext) => fileOf(event, 'meals', mealFileBits(f), ext) };
  }
  const f = readTripFilter(sp);
  const items = await tripItems(event, key, f);
  const word = { cab: 'cabs', flight: 'flights', hotel: 'stays' }[key];
  return { name: partOf(key).label, title: event.title, about: describeTrip(f), columns: TRIP_COLUMNS[key], rows: tripRows(key, items, tz), file: (ext) => fileOf(event, word, tripFileBits(f), ext) };
}

// The sheet that opens the full workbook: the event, and what each sheet holds.
export function summarySheet(event, sheets) {
  const tz = event.timezone || 'Asia/Kolkata';
  const when = event.starts_at ? `${fmt(event.starts_at, tz)}${event.ends_at ? ` to ${fmt(event.ends_at, tz)}` : ''}` : '';
  return {
    name: 'Summary', title: event.title, about: [event.venue, when].filter(Boolean).join(' - ') || 'Event itinerary', columns: ['Sheet', 'Items'], plain: true,
    rows: sheets.map((s) => [s.name, s.rows.length]),
  };
}

const WIDTH = { 'No.': 6, Date: 17, 'Departure date': 17, 'Arrival date': 17, 'Check-in date': 17, 'Check-out date': 17, Starts: 11, Ends: 11, 'Pick-up time': 12, 'Drop time': 12, 'Departure time': 13, 'Arrival time': 13, 'Check-in time': 13, 'Check-out time': 13, Type: 11, Title: 34, Where: 28, For: 26, Notes: 40, 'Guest or host': 26, Phone: 16, 'Driver phone': 16, Status: 11, Nights: 8, Day: 8, Meal: 12, Time: 11, Place: 24, Menu: 40, 'Dietary notes': 24, Expected: 10, Food: 12, 'Allergy or note': 40, 'Flight no., seat, baggage': 30, 'Address, room type': 36, 'Cab company': 20, 'Pick up from': 22, 'Drop at': 22, Driver: 18, 'Vehicle no.': 14, 'Booking no.': 14, PNR: 12, 'Booking reference': 16, Sheet: 28, Items: 10 };

// sheets: [{ name, title, about, columns, rows, plain? }] -> an .xlsx file in memory. Sheet names are at most 31 letters and unique.
export async function buildWorkbook(sheets, tz = 'Asia/Kolkata') {
  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Eventora';
  const line = { style: 'thin', color: { argb: 'FFD9D7E0' } };
  const prepared = fmt(new Date(), tz);
  for (const sh of sheets) {
    const ws = wb.addWorksheet(sh.name.slice(0, 31), { views: [{ state: 'frozen', ySplit: 5 }], pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: '5:5' } });
    ws.columns = sh.columns.map((h) => ({ width: WIDTH[h] || 20 }));
    const last = sh.columns.length;
    const note = (r, text, font) => { if (last > 1) ws.mergeCells(r, 1, r, last); const c = ws.getCell(r, 1); c.value = text; c.font = font; c.alignment = { vertical: 'middle', wrapText: true }; };
    note(1, sh.title, { bold: true, size: 15 });
    note(2, sh.about, { size: 11, color: { argb: 'FF444444' } });
    note(3, sh.plain ? `Prepared ${prepared}. Times are ${tz}.` : `${sh.rows.length} ${sh.rows.length === 1 ? 'item' : 'items'}. Times are ${tz}. Prepared ${prepared}.`, { size: 10, color: { argb: 'FF777777' } });
    ws.getRow(1).height = 24;
    const head = ws.getRow(5);
    sh.columns.forEach((h, i) => {
      const c = head.getCell(i + 1);
      c.value = h; c.font = { bold: true, color: { argb: 'FFFFFFFF' } };
      c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF2B2A33' } };
      c.alignment = { vertical: 'middle', horizontal: h === 'No.' ? 'center' : 'left' };
    });
    head.height = 22;
    sh.rows.forEach((r, n) => {
      const row = ws.getRow(6 + n);
      r.forEach((v, i) => {
        const c = row.getCell(i + 1);
        c.value = v;
        c.alignment = { vertical: 'top', wrapText: true, horizontal: sh.columns[i] === 'No.' ? 'center' : 'left' };
        c.border = { top: line, bottom: line, left: line, right: line };
      });
    });
    if (!sh.plain) ws.autoFilter = { from: { row: 5, column: 1 }, to: { row: Math.max(5, 5 + sh.rows.length), column: last } };
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}

// Every part this person may open and the event has switched on, for the full workbook.
export function fullFileName(event) { return fileOf(event, 'full-itinerary', [], 'xlsx'); }
