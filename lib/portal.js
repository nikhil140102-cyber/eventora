// Everything the guest's event pages (/portal/<slug> and its tabs) need, loaded in one place, plus small helpers for phone links and wording.
import { notFound, redirect } from 'next/navigation';
import { requireUser } from '@/lib/auth.js';
import { can } from '@/lib/permissions.js';
import { db } from '@/lib/db.js';
import { eventFeatures } from '@/lib/features.js';
import { getSetting } from '@/lib/settings.js';
import { fmtDay } from '@/lib/format.js';
import { myRequests } from '@/lib/requests.js';

export const TYPE_LABEL = { session: 'Session', flight: 'Flight', cab: 'Cab', pickup: 'Pickup', transfer: 'Transfer', hotel: 'Hotel', meal: 'Meal', other: 'Item' };
export const BOOKING_NAME = { cab: 'Cab', flight: 'Flight', hotel: 'Hotel', other: 'Booking' };

// Which colour family an itinerary item belongs to (see the .pt-ind / .pt-sky / ... classes).
export const toneOf = (type) => ({ session: 'ind', flight: 'sky', cab: 'amb', pickup: 'amb', transfer: 'amb', hotel: 'tea', meal: 'ros' })[type] || 'ind';

// ---- phone numbers ----
export const digits = (n) => String(n ?? '').replace(/\D/g, '');
export const telHref = (n) => { const d = String(n ?? '').replace(/[^+\d]/g, ''); return d ? `tel:${d}` : ''; };
// wa.me needs the country code. A ten digit Indian number gets 91 in front; anything longer is used as typed.
export const waHref = (n) => {
  let d = digits(n);
  if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
  if (d.length === 10) d = `91${d}`;
  return d.length >= 11 ? `https://wa.me/${d}` : '';
};
export const initials = (name) => String(name ?? '').trim().split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase() || '·';

// "1h 10m" between two moments, or ''.
export function durationText(a, b) {
  if (!a || !b) return '';
  const m = Math.round((new Date(b).getTime() - new Date(a).getTime()) / 60000);
  if (!(m > 0) || m > 60 * 48) return '';
  const h = Math.floor(m / 60), r = m % 60;
  return h ? `${h}h${r ? ` ${r}m` : ''}` : `${r}m`;
}
// "seat 14C" typed into the details of a flight.
export const seatFrom = (text) => (String(text ?? '').match(/\bseats?\s*[:\-]?\s*([0-9]{1,3}[A-Z]?)\b/i) || [])[1] || '';

// Day label key (YYYY-MM-DD) in the event's timezone, so items on one day group together.
export const dayKey = (d, tz) => new Date(d).toLocaleDateString('en-CA', { timeZone: tz || 'Asia/Kolkata' });
export const dayShort = (d, tz) => new Date(d).toLocaleDateString('en-IN', { timeZone: tz || 'Asia/Kolkata', weekday: 'short', day: 'numeric', month: 'short' });
export const timeOnly = (d, tz) => new Date(d).toLocaleTimeString('en-IN', { timeZone: tz || 'Asia/Kolkata', hour: 'numeric', minute: '2-digit', hour12: true }).toUpperCase();

// The tabs, in the order they appear. `show` is decided from what this guest actually has.
export const TAB_DEFS = [
  { key: 'overview', label: 'Overview', section: 'Your event' },
  { key: 'pass', label: 'My pass', section: 'Your event' },
  { key: 'trip', label: 'My trip', section: 'Your event' },
  { key: 'itinerary', label: 'Itinerary', section: 'Your event' },
  { key: 'agenda', label: 'Agenda', section: 'Your event' },
  { key: 'meals', label: 'Meals', section: 'Your event' },
  { key: 'documents', label: 'Documents', section: 'Stay organised' },
  { key: 'contacts', label: 'Contacts', section: 'Stay organised' },
  { key: 'requests', label: 'Requests', section: 'Stay organised' },
  { key: 'guests', label: 'Guest list', section: 'Stay organised' },
  { key: 'polls', label: 'Polls & feedback', section: 'Stay organised' },
];

// Loads the page data for one guest and event. Redirects or 404s when this person may not see the event.
export async function loadPortal(slug) {
  const user = await requireUser();
  // The view only returns events this person is registered for.
  const event = await db.one(`select * from v_attendee_portal where user_id = $1 and slug = $2`, [user.id, slug]);
  if (!event) notFound();
  if (!(await can(user.id, 'portal.view', event.event_id))) redirect('/forbidden');
  const confirmed = ['confirmed', 'attended'].includes(event.registration_status);
  const gated = ['pending', 'rejected'].includes(event.registration_status);
  const [ev, features, mine] = await Promise.all([
    db.one('select * from events where id = $1', [event.event_id]),
    eventFeatures(event.event_id),
    db.one('select group_id from registrations where id = $1', [event.registration_id]),
  ]);
  const groupId = mine?.group_id || null;
  const retention = Number(await getSetting('document_retention_days')) || 30;
  const tz = event.timezone;

  // Support: my group's contact, the general contacts and the escalation contact.
  const contacts = features.has('support')
    ? await db.rows(`select * from event_contacts where event_id = $1 and not is_escalation and (group_id is null or group_id = $2) order by (group_id is null), position`, [event.event_id, groupId])
    : [];
  const escalation = features.has('support')
    ? await db.rows(`select * from event_contacts where event_id = $1 and is_escalation and (group_id is null or group_id = $2) order by position`, [event.event_id, groupId])
    : [];

  const base = { user, event, ev, features, confirmed, gated, groupId, retention, tz, contacts, escalation };
  if (gated) {
    return { ...base, myGuestIds: [], food: { diet: '', notes: '' }, items: [], passGuest: null, bookings: [], meals: [], timeline: [], days: [], next: null, docs: [], extras: [], guests: [], polls: [], form: null, questions: [], submitted: false, requests: [], canRequest: false, cabs: [], flights: [], hotels: [], helper: contacts[0] || escalation[0] || null, tabs: tabsFor({ gated: true, contacts, escalation }) };
  }

  // The Guests/Hosts rows that are this person (items and bookings can be given to a row even when that person had no login then).
  const myGuests = await db.rows(
    `select g.id, g.pickup_address, g.drop_address, g.cab_remarks, g.diet, g.food_notes from guests g left join registrations r on r.id = g.registration_id where g.event_id = $1 and (r.user_id = $2 or lower(btrim(g.email)) = lower($3)) order by (r.user_id = $2) desc nulls last`,
    [event.event_id, user.id, user.email || '']
  );
  const myGuestIds = myGuests.map((x) => x.id);
  // What this person told us about food: the first row that has anything filled in.
  const food = { diet: myGuests.find((g) => g.diet)?.diet || '', notes: myGuests.find((g) => g.food_notes)?.food_notes || '' };
  // A module that is switched off shows nothing about itself on the guest's page: cab, flight, hotel and meals each have their own switch.
  const KIND_FEATURE = { cab: 'cab', flight: 'flight', hotel: 'hotel', meal: 'meals' };
  const moduleOn = (kind) => !KIND_FEATURE[kind] || features.has(KIND_FEATURE[kind]);
  const items = features.has('itinerary')
    ? await db.rows(
        `select * from itinerary_items where event_id = $1 and (user_id = $2 or guest_id = any($4::uuid[]) or (user_id is null and guest_id is null and (group_id is null or group_id = $3))) order by starts_at nulls last, created_at`,
        [event.event_id, user.id, groupId, myGuestIds]
      ).then((rs) => rs.filter((x) => moduleOn(x.type)))
    : [];
  const passGuest = confirmed
    ? await db.one(
        `select g.id from guests g left join registrations r on r.id = g.registration_id
          where g.event_id = $1 and g.side = 'guest' and (r.user_id = $2 or lower(btrim(g.email)) = lower($3)) order by (r.user_id = $2) desc nulls last limit 1`,
        [event.event_id, user.id, user.email || '']
      )
    : null;
  const bookings = features.has('travel')
    ? (await db.rows("select * from travel_bookings where event_id = $1 and (user_id = $2 or guest_id = any($3::uuid[])) and status <> 'not_booked' order by starts_at nulls last", [event.event_id, user.id, myGuestIds])).filter((b) => moduleOn(b.kind))
    : [];
  // A cab can fall back on the pickup, drop and remarks the team noted on the guest's own row.
  const gcab = myGuests.find((g) => g.pickup_address || g.drop_address || g.cab_remarks) || {};
  const cabs = bookings.filter((b) => b.kind === 'cab').map((b) => ({ ...b, from_place: b.from_place || gcab.pickup_address || '', to_place: b.to_place || gcab.drop_address || '', remarks: gcab.cab_remarks || '' }));
  const flights = bookings.filter((b) => b.kind === 'flight');
  const hotels = bookings.filter((b) => b.kind === 'hotel');
  const meals = features.has('meals') && confirmed ? await db.rows('select * from event_meals where event_id = $1 and (guest_id is null or guest_id = any($2::uuid[])) order by day_no, starts_at nulls last, position', [event.event_id, myGuestIds]) : [];

  // Cab, flight and hotel bookings sit in the itinerary as cards between the other items.
  const inItinerary = features.has('itinerary');
  const timeline = [
    ...items.map((x) => ({ key: `i${x.id}`, type: x.type, title: x.title, starts_at: x.starts_at, ends_at: x.ends_at, location: x.location, notes: x.notes })),
    ...(inItinerary ? bookings.map((b) => ({ key: `b${b.id}`, type: b.kind, title: `${BOOKING_NAME[b.kind] || 'Booking'}${b.provider ? ` · ${b.provider}` : ''}`, starts_at: b.starts_at, ends_at: b.ends_at, booking: cabs.find((c) => c.id === b.id) || b })) : []),
  ].sort((a, b) => (a.starts_at ? new Date(a.starts_at).getTime() : Infinity) - (b.starts_at ? new Date(b.starts_at).getTime() : Infinity));
  const now = Date.now();
  const next = timeline.find((x) => x.starts_at && new Date(x.ends_at || x.starts_at).getTime() >= now) || null;
  const days = [];
  for (const x of timeline) {
    const key = x.starts_at ? dayKey(x.starts_at, tz) : 'tbc';
    const label = x.starts_at ? fmtDay(x.starts_at, tz) : 'Time to be confirmed';
    const last = days[days.length - 1];
    if (last && last.key === key) last.rows.push(x);
    else days.push({ key, label, short: x.starts_at ? dayShort(x.starts_at, tz) : 'To be confirmed', rows: [x] });
  }

  const docs = features.has('documents') && confirmed
    ? await db.rows('select id, doc_type, kind, file_name, status, note, delete_after from guest_documents where event_id = $1 and (user_id = $2 or guest_id = any($3::uuid[])) order by uploaded_at', [event.event_id, user.id, myGuestIds])
    : [];
  const extras = await db.rows('select * from event_extras where event_id = $1 and (user_id is null or user_id = $2) order by position', [event.event_id, user.id]);
  const guests = features.has('guest_list') && event.guest_list_visibility !== 'hidden'
    ? await db.rows('select name, company, kind from v_guest_list where event_id = $1 order by name', [event.event_id])
    : [];
  const polls = confirmed && features.has('polls')
    ? await db.rows(`select * from polls where event_id = $1 and status in ('open','closed') order by created_at`, [event.event_id])
    : [];
  for (const p of polls) {
    p.options = await db.rows('select option_id as id, label, votes from v_poll_results where poll_id = $1 order by position', [p.id]);
    const mineVote = await db.one('select option_id from poll_votes where poll_id = $1 and user_id = $2', [p.id, user.id]);
    p.myVote = mineVote?.option_id ?? null;
  }
  const form = confirmed && features.has('feedback') ? await db.one(`select * from feedback_forms where event_id = $1 and status = 'open'`, [event.event_id]) : null;
  let questions = [];
  let submitted = false;
  if (form) {
    questions = await db.rows('select * from feedback_questions where form_id = $1 order by position', [form.id]);
    submitted = !!(await db.one('select 1 as x from feedback_responses where form_id = $1 and user_id = $2', [form.id, user.id]));
  }

  // Requests: a confirmed guest can ask the team for a cab, a hotel or anything else.
  const canRequest = confirmed && (await can(user.id, 'request.create', event.event_id));
  const requests = canRequest ? await myRequests(event.event_id, user.id) : [];

  const out = { ...base, requests, canRequest, myGuestIds, food, items, passGuest, bookings, cabs, flights, hotels, meals, timeline, days, next, docs, extras, guests, polls, form, questions, submitted, inItinerary, helper: contacts[0] || escalation[0] || null };
  out.tabs = tabsFor(out);
  return out;
}

// Which tabs this guest sees, each with a small badge where there is something to do.
export function tabsFor(d) {
  if (d.gated) {
    return TAB_DEFS.filter((t) => t.key === 'overview' || (t.key === 'contacts' && (d.contacts.length || d.escalation.length))).map((t) => ({ ...t }));
  }
  const slots = 2; // the two ID document slots
  const hasDriverCab = (d.cabs || []).some((c) => c.driver_name || c.driver_phone);
  const show = {
    overview: true,
    pass: !!d.passGuest,
    trip: d.features.has('travel'),
    itinerary: d.features.has('itinerary') && d.timeline.length > 0,
    agenda: !!String(d.ev.agenda ?? '').trim(),
    meals: d.features.has('meals') && d.confirmed,
    documents: d.features.has('documents') && d.confirmed,
    contacts: d.contacts.length > 0 || d.escalation.length > 0 || hasDriverCab,
    requests: !!d.canRequest,
    guests: d.features.has('guest_list') && d.event.guest_list_visibility !== 'hidden',
    polls: d.confirmed && ((d.polls || []).length > 0 || !!d.form),
  };
  const badge = {
    trip: hasDriverCab ? { text: 'Cab ready', tone: 'g' } : null,
    itinerary: d.timeline.length ? { text: String(d.timeline.length), tone: 'i' } : null,
    requests: (() => { const n = (d.requests || []).filter((r) => r.status === 'pending').length; return n ? { text: `${n} open`, tone: 'a' } : null; })(),
    meals: d.features.has('meals') && d.confirmed && d.myGuestIds.length && !d.food.diet ? { text: 'Tell us', tone: 'a' } : null,
    documents: d.features.has('documents') && d.confirmed && d.docs.length < slots ? { text: `${slots - d.docs.length} to do`, tone: 'a' } : null,
    polls: (() => {
      const live = (d.polls || []).filter((p) => p.status === 'open' && !p.myVote).length + (d.form && !d.submitted ? 1 : 0);
      return live ? { text: String(live), tone: 'r' } : null;
    })(),
  };
  return TAB_DEFS.filter((t) => show[t.key]).map((t) => ({ ...t, badge: badge[t.key] || null }));
}
