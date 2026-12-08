import { redirect } from 'next/navigation';
import { db } from './db.js';
import { isUuid } from './format.js';
import { str, url } from './guard.js';

// Shared by the event server actions. Not a 'use server' file on purpose: none of this is callable from the browser.

export const EVENT_TABS = [
  'registrations', 'guests', 'hosts', 'contacts', 'polls', 'feedback', 'plan', 'checklist', 'email',
  'setup', 'itinerary', 'meals', 'travel', 'hotel', 'cab', 'budget', 'documents',
];

export async function eventById(id) {
  if (!isUuid(id)) redirect('/forbidden');
  const e = await db.one('select * from events where id = $1', [id]);
  if (!e) redirect('/forbidden');
  return e;
}

// Where to go after an action: the tab the form was on.
export function backTo(e, formData, params = {}, tab = null) {
  const t = tab ?? str(formData, 'tab');
  return url(`/admin/events/${e.slug}${EVENT_TABS.includes(t) ? `/${t}` : ''}`, params);
}

export const optNum = (v) => (v === '' || v == null ? null : Number.isFinite(Number(v)) ? Math.max(0, Math.floor(Number(v))) : null);

// Is this person registered for the event? (Used so a booking, itinerary item or extra can only target a real guest.)
export async function registeredUser(eventId, userId) {
  if (!isUuid(userId)) return null;
  return db.one(
    `select u.id, u.full_name, u.email from users u join registrations r on r.user_id = u.id where r.event_id = $1 and u.id = $2`,
    [eventId, userId]
  );
}

export async function groupOf(eventId, groupId) {
  if (!isUuid(groupId)) return null;
  return db.one('select id, name from event_groups where id = $1 and event_id = $2', [groupId, eventId]);
}

export function httpUrl(v) {
  try {
    const u = new URL(String(v).trim());
    return ['http:', 'https:'].includes(u.protocol) ? u.toString() : null;
  } catch {
    return null;
  }
}

// Everyone who can take a booking, an itinerary item or a document: the Guests and Hosts lists together.
export async function eventPeople(eventId) {
  return db.rows(
    `select g.id, g.full_name, g.email, g.side from guests g where g.event_id = $1 and g.status <> 'not_attended' order by g.full_name limit 500`,
    [eventId]
  );
}
export const personLabel = (g) => `${g.full_name || g.email}${g.side === 'host' ? ' (host)' : ''}`;

// One person from the Guests or Hosts list, plus the login (user) they have if any.
export async function eventGuest(eventId, guestId) {
  if (!isUuid(guestId)) return null;
  return db.one(
    `select g.id, g.full_name, g.email, g.side, g.registration_id, g.status,
            (select u.id from users u where lower(u.email) = lower(btrim(g.email)) limit 1) as user_id
       from guests g where g.event_id = $1 and g.id = $2`,
    [eventId, guestId]
  );
}

// Who a meal is for: "all" (or nothing) = the whole event, otherwise one guest or host of this event. bad = a guest that is not on the list.
export async function mealFor(eventId, formData) {
  const v = String(formData.get('guest_id') || '').trim();
  if (!v || v === 'all') return { id: null, name: '', bad: false };
  const g = await eventGuest(eventId, v);
  return g ? { id: g.id, name: g.full_name || g.email, bad: false } : { id: null, name: '', bad: true };
}

// Reads the person a form is about: a guest_id from the combined list, or (older forms) a registered user's id.
export async function pickPerson(eventId, formData) {
  const gid = String(formData.get('guest_id') || '');
  if (gid) { const g = await eventGuest(eventId, gid); return g ? { guest_id: g.id, user_id: g.user_id, name: g.full_name || g.email } : null; }
  const u = await registeredUser(eventId, String(formData.get('user_id') || ''));
  if (!u) return null;
  const g = await db.one(
    `select id from guests where event_id = $1 and (registration_id in (select id from registrations where event_id = $1 and user_id = $2) or lower(btrim(email)) = lower($3)) order by from_registration desc limit 1`,
    [eventId, u.id, u.email || '']
  );
  return { guest_id: g ? g.id : null, user_id: u.id, name: u.full_name || u.email };
}
