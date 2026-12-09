import { db } from './db.js';
import { hashPassword, randomPassword, TEMP_PASSWORD_HOURS } from './passwords.js';
import { appUrl, sendTemplate } from './mail.js';
import { fmt, isEmail, joinLink, whereText } from './format.js';
import { audit } from './audit.js';
import { getOrg } from './permissions.js';
import { syncGuestFromRegistration } from './guestsync.js';
import { accessUntilFor } from './guestaccess.js';

// Registers a person for an event: creates their account if needed, gives them the attendee role for
// the event, and emails their login. Used by the public form and by "Add registration" in the admin.
// Returns { error } or { ok: true, isNew, status }. Not in a 'use server' file on purpose.
export async function registerAttendee({ event, email, fullName, phone = '', company = '', jobTitle = '', status = 'confirmed', actorId = null, chosenPassword = '', silent = false, source = 'registration', answers = {} }) {
  email = String(email || '').trim().toLowerCase();
  fullName = String(fullName || '').trim();
  if (!fullName) return { error: 'Please enter a name.' };
  if (!isEmail(email)) return { error: 'Please enter a valid email address.' };

  const org = await getOrg();
  const attendeeRole = await db.one(`select id from roles where key = 'attendee'`);
  chosenPassword = String(chosenPassword || '');
  if (chosenPassword && chosenPassword.length < 8) return { error: 'The password must be at least 8 characters.' };
  const password = chosenPassword || randomPassword();
  const expires = new Date(Date.now() + TEMP_PASSWORD_HOURS * 3600 * 1000);

  const result = await db.tx(async (t) => {
    let user = await t.one('select id, full_name from users where lower(email) = $1', [email]);
    let isNew = false;
    if (!user) {
      isNew = true;
      user = await t.one(
        `insert into users (email, password_hash, full_name, phone, company, job_title, status, source, must_change_password, temp_credential_expires_at)
         values ($1,$2,$3,$4,$5,$6,'active',$7,$9,$8::timestamptz) returning id, full_name`,
        [email, await hashPassword(password), fullName, phone, company, jobTitle, actorId ? 'admin_created' : 'registration', chosenPassword ? null : expires.toISOString(), !chosenPassword]
      );
    }
    const reg = await t.one(
      `insert into registrations (event_id, user_id, status, source, answers) values ($1,$2,$3,$4,$5::jsonb)
       on conflict (event_id, user_id) do nothing returning id, status`,
      [event.id, user.id, status, source, JSON.stringify(answers || {})]
    );
    if (!reg) return { already: true };
    await syncGuestFromRegistration(t, reg.id);
    const hasRole = await t.one(`select 1 as x from memberships where user_id = $1 and role_id = $2 and event_id = $3`, [user.id, attendeeRole.id, event.id]);
    if (!hasRole) {
      await t.query(`insert into memberships (user_id, role_id, org_id, event_id) values ($1,$2,$3,$4)`, [user.id, attendeeRole.id, org.id, event.id]);
    }
    // Every guest login stops working 15 days after the event (accounts that also work for the team never expire this way).
    const team = isNew ? null : await t.one(`select 1 as x from memberships m join roles r on r.id = m.role_id where m.user_id = $1 and r.key <> 'attendee' limit 1`, [user.id]);
    if (!team) {
      await t.query(`update users set access_until = greatest(coalesce(access_until, $2::timestamptz), $2::timestamptz) where id = $1`, [user.id, accessUntilFor(event).toISOString()]);
    }
    await audit(t, actorId || user.id, 'registration.created', 'event', event.id, { email, isNew, by: actorId ? 'admin' : 'self' });
    return { isNew, status: reg.status, name: user.full_name || fullName };
  });

  if (result.already) return { error: 'This email is already registered for the event.' };

  if (silent) return { ok: true, isNew: result.isNew, status: result.status };
  // A registration waiting for approval gets a short "we have it" email; the access email comes on acceptance.
  if (result.status === 'pending' && event.approval_required) {
    await sendTemplate('registration_received', email, {
      name: result.name,
      event: event.title,
      date: event.starts_at ? fmt(event.starts_at, event.timezone) : 'To be announced',
      venue: whereText(event, 'To be announced'),
      join_link: joinLink(event),
    }, { eventId: event.id });
    return { ok: true, isNew: result.isNew, status: result.status };
  }
  await sendTemplate(result.isNew ? (chosenPassword ? 'registration_confirmed' : 'registration_confirmation') : 'registration_existing', email, {
    name: result.name,
    event: event.title,
    status: result.status,
    date: event.starts_at ? fmt(event.starts_at, event.timezone) : 'To be announced',
    venue: whereText(event, 'To be announced'),
      join_link: joinLink(event),
    email,
    password,
    expires: fmt(expires),
    login_url: `${appUrl()}/login`,
    forgot_url: `${appUrl()}/forgot-password`,
  }, { eventId: event.id });
  return { ok: true, isNew: result.isNew, status: result.status };
}
