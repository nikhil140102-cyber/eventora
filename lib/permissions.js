import { cache } from 'react';
import { redirect } from 'next/navigation';
import { db, grantsEpoch } from './db.js';

// Everything a user is allowed to do, read once per request. can(), userPermissions() and eventScope() all answer
// from this list, so a page no longer asks the database the same question many times.
const perRequest = cache(() => new Map());

async function grantsOf(userId) {
  const memo = perRequest();
  const epoch = grantsEpoch();
  const hit = memo.get(userId);
  if (hit && hit.epoch === epoch) return hit.promise;
  const promise = db.rows(
    `select rp.permission, m.event_id
       from memberships m join role_permissions rp on rp.role_id = m.role_id
      where m.user_id = $1`,
    [userId]
  );
  memo.set(userId, { epoch, promise });
  promise.catch(() => memo.delete(userId));
  return promise;
}

// Does this user hold the permission? With no eventId, only organisation-wide roles count.
// With an eventId, organisation-wide roles and roles tied to that event both count.
export async function can(userId, permission, eventId = null) {
  const want = eventId ? String(eventId).toLowerCase() : null;
  return (await grantsOf(userId)).some(
    (g) => g.permission === permission && (g.event_id == null || (want !== null && String(g.event_id).toLowerCase() === want))
  );
}

// All permissions a user holds anywhere (used to decide which menu links to show).
export async function userPermissions(userId) {
  return new Set((await grantsOf(userId)).map((g) => g.permission));
}

// Events the user may use a permission for. Returns 'all' for organisation-wide roles.
export async function eventScope(userId, permission) {
  const rows = (await grantsOf(userId)).filter((g) => g.permission === permission);
  if (rows.some((r) => r.event_id === null)) return 'all';
  return rows.map((r) => r.event_id);
}

export async function requireCan(userId, permission, eventId = null) {
  if (!(await can(userId, permission, eventId))) redirect('/forbidden');
}

export async function getOrg() {
  return db.one('select id, name from organizations order by created_at limit 1');
}

// The person's roles, for the badge in the sidebar and the user screens.
export async function userRoles(userId) {
  return db.rows(
    `select m.id as membership_id, r.key, r.name, r.scope, m.event_id, e.title as event_title
       from memberships m join roles r on r.id = m.role_id left join events e on e.id = m.event_id
      where m.user_id = $1 order by r.name`,
    [userId]
  );
}
