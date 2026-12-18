// Each person's own plan for an event as plain text, for the {{itinerary}} family of fill-in fields in emails.
// It follows what the guest sees on their own event page (lib/portal.js loadPortal): the same items, bookings and meals, the same module switches.
// The event's data is loaded once (loadPlanData), then cut down for each person in memory (planFor), so one email to 300 people is a handful of queries.
// Not a 'use server' file: nothing here is callable from the browser.
import { db } from '@/lib/db.js';
import { eventFeatures } from '@/lib/features.js';
import { fmtDay, fmtTime } from '@/lib/format.js';
import { BOOKING_NAME, TYPE_LABEL } from '@/lib/portal.js';
import { MEAL_SORT_MIN } from '@/lib/meals.js';

export const PLAN_FIELDS = ['itinerary', 'itinerary_today', 'itinerary_tomorrow', 'travel', 'meals'];
export const PLAN_HELP = {
  itinerary: 'the whole plan, day by day: sessions, pickups, cab, flight, hotel and meals',
  itinerary_today: "only today's part of the plan",
  itinerary_tomorrow: "only tomorrow's part of the plan",
  travel: 'cab, flight and hotel bookings only, day by day',
  meals: 'meals only, day by day',
};

const fieldRe = (f) => new RegExp(`\\{\\{\\s*${f}\\s*\\}\\}`);
// Which plan fields a piece of text uses.
export const planFieldsIn = (text) => PLAN_FIELDS.filter((f) => fieldRe(f).test(String(text || '')));

// Module that has to be on for each kind of item (same table as the guest's page).
const KIND_FEATURE = { cab: 'cab', flight: 'flight', hotel: 'hotel', meal: 'meals' };

export async function loadPlanData(event) {
  const [features, items, bookings, meals, guests, regs] = await Promise.all([
    eventFeatures(event.id),
    db.rows('select * from itinerary_items where event_id = $1 order by starts_at nulls last, created_at', [event.id]),
    db.rows('select * from travel_bookings where event_id = $1 order by starts_at nulls last', [event.id]),
    db.rows('select * from event_meals where event_id = $1 order by day_no, starts_at nulls last, position', [event.id]),
    db.rows(
      `select g.id, g.email, g.pickup_address, g.drop_address, rg.user_id as reg_user_id, rg.group_id as reg_group_id
         from guests g left join registrations rg on rg.id = g.registration_id where g.event_id = $1`,
      [event.id]
    ),
    db.rows(`select r.user_id, r.group_id, r.status, lower(u.email) as email from registrations r join users u on u.id = r.user_id where r.event_id = $1`, [event.id]),
  ]);
  return { event, tz: event.timezone || 'Asia/Kolkata', features, items, bookings, meals, guests, regs };
}

const dayKey = (d, tz) => new Date(d).toLocaleDateString('en-CA', { timeZone: tz });
const addDays = (key, n) => new Date(Date.parse(`${key}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const dayLabel = (key) => fmtDay(new Date(`${key}T12:00:00Z`), 'UTC');
const clock = (d, tz) => fmtTime(d, tz).toUpperCase();
const minutesOf = (d, tz) => {
  const [h, m] = new Date(d).toLocaleTimeString('en-GB', { timeZone: tz, hour12: false, hour: '2-digit', minute: '2-digit' }).split(':').map(Number);
  return (h % 24) * 60 + m;
};
const clean = (s) => (s == null || s === false ? '' : String(s)).replace(/\s+/g, ' ').trim();
const STATUS_NOTE = { changed: 'changed', delayed: 'delayed' };

// Everything this person has, as a flat list of { key, kind, at, order, head, lines }.
function entriesFor(data, person) {
  const { tz, features: f, event } = data;
  const email = clean(person.email).toLowerCase();
  const reg = data.regs.find((r) => (person.userId && r.user_id === person.userId) || (email && r.email === email)) || null;
  // Someone whose place is not confirmed or declined sees nothing on their page, so they get nothing here.
  if (reg && ['pending', 'rejected'].includes(reg.status)) return [];
  const userId = reg?.user_id || person.userId || null;
  const mine = data.guests.filter((g) => (userId && g.reg_user_id === userId) || (email && clean(g.email).toLowerCase() === email));
  const guestIds = new Set(mine.map((g) => g.id));
  const groupId = reg?.group_id || mine.map((g) => g.reg_group_id).find(Boolean) || null;
  const confirmed = reg ? ['confirmed', 'attended'].includes(reg.status) : true;
  const on = (kind) => !KIND_FEATURE[kind] || f.has(KIND_FEATURE[kind]);
  const pickup = mine.find((g) => g.pickup_address)?.pickup_address || '';
  const drop = mine.find((g) => g.drop_address)?.drop_address || '';
  const out = [];
  const add = (kind, at, order, head, lines, day = null, sortMin = null) => out.push({ kind, at: at ? new Date(at) : null, order, head, lines: lines.map(clean).filter(Boolean), day, sortMin });

  if (f.has('itinerary')) {
    for (const x of data.items) {
      const forMe = (userId && x.user_id === userId) || (x.guest_id && guestIds.has(x.guest_id)) || (!x.user_id && !x.guest_id && (!x.group_id || x.group_id === groupId));
      if (!forMe || !on(x.type)) continue;
      const sameDay = x.starts_at && x.ends_at && dayKey(x.starts_at, tz) === dayKey(x.ends_at, tz) && new Date(x.ends_at) > new Date(x.starts_at);
      add(x.type === 'meal' ? 'meal' : 'item', x.starts_at, 5, `${TYPE_LABEL[x.type] || 'Item'}: ${clean(x.title)}${x.location ? ` (${clean(x.location)})` : ''}`, [x.notes], null);
      if (sameDay) out[out.length - 1].until = clock(x.ends_at, tz);
    }
  }
  if (f.has('travel')) {
    for (const b of data.bookings) {
      const forMe = (userId && b.user_id === userId) || (b.guest_id && guestIds.has(b.guest_id));
      if (!forMe || !on(b.kind) || b.status === 'cancelled' || b.status === 'not_booked') continue;
      const note = STATUS_NOTE[b.status] ? ` (${STATUS_NOTE[b.status]})` : '';
      const who = [b.provider, b.reference && `ref ${b.reference}`].filter(Boolean).join(', ');
      if (b.kind === 'cab') {
        const from = clean(b.from_place) || clean(pickup);
        const to = clean(b.to_place) || clean(drop);
        const route = from || to ? `${from || 'Pickup to be confirmed'} to ${to || 'drop to be confirmed'}` : '';
        const driver = [b.driver_name && `Driver ${clean(b.driver_name)}`, b.driver_phone, b.vehicle_no && `vehicle ${clean(b.vehicle_no)}`].filter(Boolean).join(', ');
        add('cab', b.starts_at, 3, `Cab${route ? `: ${route}` : ''}${note}`, [who, driver, b.details]);
      } else if (b.kind === 'flight') {
        const arrives = b.ends_at ? `Arrives ${dayKey(b.starts_at || b.ends_at, tz) === dayKey(b.ends_at, tz) ? '' : `${new Date(b.ends_at).toLocaleDateString('en-IN', { timeZone: tz, day: 'numeric', month: 'short' })}, `}${clock(b.ends_at, tz)}` : '';
        add('flight', b.starts_at, 3, `Flight${who ? `: ${who}` : ''}${note}`, [arrives, b.details]);
      } else if (b.kind === 'hotel') {
        const name = clean(b.provider);
        if (b.starts_at) add('hotel', b.starts_at, 4, `Hotel check-in${name ? `: ${name}` : ''}${note}`, [b.reference && `Booking ref ${b.reference}`, b.details]);
        if (b.ends_at) add('hotel', b.ends_at, 4, `Hotel check-out${name ? `: ${name}` : ''}${note}`, b.starts_at ? [] : [b.reference && `Booking ref ${b.reference}`, b.details]);
        if (!b.starts_at && !b.ends_at) add('hotel', null, 4, `Hotel${name ? `: ${name}` : ''}${note}`, [b.reference && `Booking ref ${b.reference}`, b.details]);
      } else {
        add('other', b.starts_at, 5, `${BOOKING_NAME[b.kind] || 'Booking'}${who ? `: ${who}` : ''}${note}`, [b.details]);
      }
    }
  }
  if (f.has('meals') && confirmed) {
    const startKey = event.starts_at ? dayKey(event.starts_at, tz) : null;
    for (const m of data.meals) {
      if (m.guest_id && !guestIds.has(m.guest_id)) continue;
      // A meal has a day but no time of day, so it is listed under its date without a clock.
      const day = m.starts_at ? dayKey(m.starts_at, tz) : startKey ? addDays(startKey, (m.day_no || 1) - 1) : `day-${m.day_no || 1}`;
      add('meal', null, 6 + (m.position || 0) / 1000, `${clean(m.meal) || 'Meal'}${m.place ? ` at ${clean(m.place)}` : ''}`, [m.menu && `Menu: ${clean(m.menu)}`, m.dietary && `Note: ${clean(m.dietary)}`], day, MEAL_SORT_MIN[m.meal] ?? 720);
    }
  }
  return out;
}

// Groups entries by day (in the event's time zone) in time order and writes them out. withHeads=false is for a single day.
function writeDays(entries, tz, { withHeads = true } = {}) {
  const rows = entries.map((e) => ({ ...e, day: e.at ? dayKey(e.at, tz) : e.day || 'tbc' }));
  rows.sort((a, b) => {
    if (a.day !== b.day) return a.day === 'tbc' ? 1 : b.day === 'tbc' ? -1 : a.day < b.day ? -1 : 1;
    const ma = a.at ? minutesOf(a.at, tz) : a.sortMin ?? 1e6 + a.order;
    const mb = b.at ? minutesOf(b.at, tz) : b.sortMin ?? 1e6 + b.order;
    return ma - mb || a.order - b.order;
  });
  const days = [];
  for (const r of rows) {
    const last = days[days.length - 1];
    if (last && last.day === r.day) last.rows.push(r);
    else days.push({ day: r.day, rows: [r] });
  }
  return days
    .map((d) => {
      const lines = d.rows.map((r) => {
        const time = r.at ? `${clock(r.at, tz)}${r.until ? ` to ${r.until}` : ''}` : '';
        const pad = '  ';
        const first = `${pad}${time ? `${time}  ` : ''}${r.head}`;
        const cont = ' '.repeat(pad.length + (time ? time.length + 2 : 2));
        return [first, ...r.lines.map((l) => `${cont}${l}`)].join('\n');
      });
      const head = !withHeads ? [] : [d.day === 'tbc' ? 'Time to be confirmed' : /^\d{4}-\d{2}-\d{2}$/.test(d.day) ? dayLabel(d.day) : `Day ${d.day.replace('day-', '')}`];
      return [...head, ...lines].join('\n');
    })
    .join(withHeads ? '\n\n' : '\n');
}

// What one person's {{itinerary}}, {{itinerary_today}}, {{itinerary_tomorrow}}, {{travel}} and {{meals}} say. An empty string means: nothing to show.
// person: { email, userId? }. now: the moment the email is sent (today and tomorrow are days in the event's time zone).
export function planFor(data, person, now = new Date()) {
  const tz = data.tz;
  const all = entriesFor(data, person);
  const today = dayKey(now, tz);
  const tomorrow = addDays(today, 1);
  const dayOf = (e) => (e.at ? dayKey(e.at, tz) : e.day);
  const text = (list, opts) => (list.length ? writeDays(list, tz, opts) : '');
  return {
    itinerary: text(all),
    itinerary_today: text(all.filter((e) => dayOf(e) === today), { withHeads: false }),
    itinerary_tomorrow: text(all.filter((e) => dayOf(e) === tomorrow), { withHeads: false }),
    travel: text(all.filter((e) => ['cab', 'flight', 'hotel'].includes(e.kind))),
    meals: text(all.filter((e) => e.kind === 'meal')),
  };
}

// True when every plan field the message uses is empty for this person, so the message would have nothing to say.
export const planIsEmpty = (plan, used) => used.length > 0 && used.every((f) => !plan[f]);

// Shown in a test email when the person testing has no plan of their own, so they can still see how the fill-in fields look.
const SAMPLE_DAY = `  9:00 AM  Cab: Airport to Hotel Grand
           Sample Cabs, ref CAB123, Driver Ramesh, +91 98765 43210, vehicle MH 12 AB 1234
  1:00 PM  Lunch at The Terrace
           Menu: Buffet
  7:30 PM  Session: Welcome dinner (Ballroom)`;
export const SAMPLE_PLAN = {
  itinerary: `Thursday, 12 March 2026\n${SAMPLE_DAY}\n\nFriday, 13 March 2026\n  10:00 AM  Session: Keynote (Main hall)\n  12:00 PM  Hotel check-out: Hotel Grand`,
  itinerary_today: SAMPLE_DAY,
  itinerary_tomorrow: '  10:00 AM  Session: Keynote (Main hall)\n  12:00 PM  Hotel check-out: Hotel Grand',
  travel: `Thursday, 12 March 2026\n  9:00 AM  Cab: Airport to Hotel Grand\n           Sample Cabs, ref CAB123, Driver Ramesh, +91 98765 43210, vehicle MH 12 AB 1234\n\nFriday, 13 March 2026\n  12:00 PM  Hotel check-out: Hotel Grand`,
  meals: 'Thursday, 12 March 2026\n  1:00 PM  Lunch at The Terrace\n           Menu: Buffet',
};
