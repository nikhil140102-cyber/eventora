import { db } from './db.js';
import { isEmail } from './format.js';
import { registerAttendee } from './registration.js';
import { issueGuestAccess } from './guestaccess.js';

// A guest or host the team adds by hand gets a real attendee login for the event, so they show up as registered, have a
// dashboard, and the Email tab can reach them (including a message with their login details) in one go.
// No email is sent here: logins go out later from the Email tab, when the team decides. Not in a 'use server' file on purpose.

// How many logins one click of "Create logins" makes. Each one hashes a password, so this keeps a click well inside the time limit.
export const LOGIN_BATCH = 60;

// Guests (or hosts) with an email who have no registration for this event yet. Someone whose registration was cancelled or
// rejected counts as having one: that was the team's decision and is not undone from here. "Not attended" guests are left out.
const NEEDS_LOGIN = `select g.id, g.full_name, g.email, g.phone, g.company, g.designation, g.status, g.side
  from guests g
 where g.event_id = $1 and btrim(g.email) <> '' and g.status <> 'not_attended'
   and not exists (select 1 from registrations r join users u on u.id = r.user_id where r.event_id = g.event_id and lower(u.email) = lower(btrim(g.email)))`;

export async function guestsWithoutLogin(eventId, side = '') {
  const rows = await db.rows(`${NEEDS_LOGIN}${side ? ' and g.side = $2' : ''} order by g.created_at, g.full_name`, side ? [eventId, side] : [eventId]);
  return rows.filter((g) => isEmail(String(g.email).trim().toLowerCase()));
}

// Makes the login and the registration for one guest row. Returns { made }, { already } or { error }.
// The guest row is linked to the new registration by guestsync, so nobody is listed twice.
// A typed password (at least 8 characters) is used as it is for a new account: the guest is not asked to change it, and the team can see it
// in the Password column and on the guest board. Left empty, the account gets a temporary password that goes out with the Email tab.
// An account that already existed keeps its password ({ made, kept: true } when one was typed).
export async function createGuestLogin(event, g, actorId, password = '') {
  const attended = g.status === 'attended';
  const email = String(g.email).trim();
  const typed = String(password || '');
  const r = await registerAttendee({
    event,
    email,
    fullName: g.full_name,
    phone: g.phone || '',
    company: g.company || '',
    jobTitle: g.designation || '',
    status: attended ? 'attended' : 'confirmed',
    actorId,
    chosenPassword: typed,
    silent: true,
    source: 'guest_list',
  });
  if (r.error) return /already registered/i.test(r.error) ? { already: true } : { error: r.error };
  const user = await db.one('select id from users where lower(email) = lower($1)', [email]);
  if (attended && user) await db.query('update registrations set checked_in_at = coalesce(checked_in_at, now()) where event_id = $1 and user_id = $2', [event.id, user.id]);
  // The typed password is kept (encrypted) so the Password column and the guest board can show it.
  if (typed && r.isNew && user) await issueGuestAccess(event, user.id, { password: typed });
  return { made: true, isNew: r.isNew, typed: !!typed && r.isNew, kept: !!typed && !r.isNew };
}

// "Create logins for everyone on the list who has none". side '' = guests and hosts, or 'guest' / 'host'.
export async function createLoginsFor(event, actorId, side = '', limit = LOGIN_BATCH) {
  const rows = await guestsWithoutLogin(event.id, side);
  const out = { made: 0, already: 0, failed: 0, left: 0, firstError: '' };
  for (const g of rows.slice(0, limit)) {
    const r = await createGuestLogin(event, g, actorId);
    if (r.made) out.made += 1;
    else if (r.already) out.already += 1;
    else { out.failed += 1; out.firstError ||= `${g.full_name}: ${r.error}`; }
  }
  out.left = Math.max(0, rows.length - limit);
  return out;
}
