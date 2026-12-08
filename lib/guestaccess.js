import crypto from 'node:crypto';
import { db } from './db.js';
import { hashPassword, randomPassword } from './passwords.js';
import { fmt } from './format.js';

// A guest's login works until 15 days after the event (counted from the event's end, or its start if there is no end).
// An event with no date, or one that ended more than 15 days ago, gives 15 days from the moment the guest is confirmed.
// Kept out of the 'use server' files on purpose: none of this may be callable from the browser.
export const GUEST_ACCESS_DAYS = 15;

export function accessUntilFor(event, now = new Date()) {
  const base = event?.ends_at || event?.starts_at;
  const day = 24 * 3600 * 1000;
  const until = base ? new Date(new Date(base).getTime() + GUEST_ACCESS_DAYS * day) : null;
  return until && until > now ? until : new Date(now.getTime() + GUEST_ACCESS_DAYS * day);
}

// When the event's dates change, guests who already have an end date keep it or get the later one (never an earlier one),
// so a postponed event does not lock its guests out. Accounts that also work for the team are left alone.
export async function extendGuestAccess(event) {
  const base = event?.ends_at || event?.starts_at;
  if (!base) return;
  const until = new Date(new Date(base).getTime() + GUEST_ACCESS_DAYS * 24 * 3600 * 1000);
  await db.query(
    `update users u set access_until = greatest(u.access_until, $2::timestamptz)
      where u.access_until is not null and u.access_until < $2::timestamptz
        and u.id in (select user_id from registrations where event_id = $1)
        and not exists (select 1 from memberships m join roles r on r.id = m.role_id where m.user_id = u.id and r.key <> 'attendee')`,
    [event.id, until.toISOString()]
  );
}

function key() {
  const secret = process.env.AUTH_SECRET || 'dev-only-secret-change-me-before-production';
  return crypto.createHash('sha256').update(`eventora-board:${secret}`).digest();
}
export function sealPassword(pw) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key(), iv);
  const enc = Buffer.concat([c.update(pw, 'utf8'), c.final()]);
  return [iv, c.getAuthTag(), enc].map((b) => b.toString('base64')).join('.');
}
export function openPassword(sealed) {
  try {
    const [iv, tag, enc] = String(sealed || '').split('.').map((x) => Buffer.from(x, 'base64'));
    const d = crypto.createDecipheriv('aes-256-gcm', key(), iv);
    d.setAuthTag(tag);
    return Buffer.concat([d.update(enc), d.final()]).toString('utf8');
  } catch { return null; }
}

// Makes sure the guest can log in until the end of their access. Gives a new password to someone who has not chosen
// their own (or when reset is true); someone who already chose a password keeps it and only gets the longer access.
// { password } sets exactly that password (typed by an admin); { reset: true } makes a random one; neither keeps what the guest has.
export async function issueGuestAccess(event, userId, { reset = false, password: given = '' } = {}) {
  const user = await db.one('select id, email, full_name, must_change_password, last_login_at, board_password_enc, access_until from users where id = $1', [userId]);
  if (!user) return null;
  const until = accessUntilFor(event);
  const force = reset || !!given;
  // Someone who chose their own password when registering (or later) keeps it.
  const keepsOwn = !force && !user.board_password_enc && !user.must_change_password;
  const have = !force && user.board_password_enc ? openPassword(user.board_password_enc) : null;
  let password = have;
  if (!keepsOwn && !have) {
    password = given || randomPassword();
    await db.query(
      `update users set password_hash = $2, must_change_password = false, temp_credential_expires_at = null, board_password_enc = $3, updated_at = now() where id = $1`,
      [user.id, await hashPassword(password), sealPassword(password)]
    );
  }
  const later = user.access_until && new Date(user.access_until) > until ? new Date(user.access_until) : until;
  await db.query('update users set access_until = $2 where id = $1', [user.id, later.toISOString()]);
  return { email: user.email, name: user.full_name, password, until: later, untilText: fmt(later) };
}

// True when a guest-only account has run out of access (accounts that also work for the team never expire this way).
export async function guestAccessEnded(userId) {
  const row = await db.one(
    `select u.access_until,
            exists (select 1 from memberships m join roles r on r.id = m.role_id where m.user_id = u.id and r.key <> 'attendee') as is_team
       from users u where u.id = $1`,
    [userId]
  );
  return !!(row && row.access_until && new Date(row.access_until) < new Date() && !row.is_team);
}

// True when the account belongs to a guest only. Accounts that also work for the team (any role other than attendee) are managed
// from the Users page, so a guest list or guest board can never be used to change their password.
export async function isGuestOnly(userId) {
  const r = await db.one(
    `select exists (select 1 from memberships m join roles r on r.id = m.role_id where m.user_id = $1 and r.key <> 'attendee') as team`,
    [userId]
  );
  return !r?.team;
}

// What the admin tables say about a guest's password: the password itself while the team knows it, otherwise who holds it.
export function loginInfo(row, status = 'confirmed') {
  const pw = row.board_password_enc ? openPassword(row.board_password_enc) : null;
  if (pw) return { pw, note: '' };
  if (['pending', 'waitlisted', 'rejected', 'cancelled'].includes(status)) return { pw: null, note: 'Issued when accepted' };
  return { pw: null, note: row.must_change_password ? 'Temporary login emailed' : 'Chosen by the guest' };
}
