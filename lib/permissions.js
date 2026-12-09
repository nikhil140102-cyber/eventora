import { cache } from 'react';
import { redirect } from 'next/navigation';
import { db, grantsEpoch } from './db.js';

// Everything a user is allowed to do, read once per request. can(), userPermissions() and eventScope() all answer
// from this list, so a page no longer asks the database the same question many times.
const perRequest = cache(() => ({ grants: new Map(), events: new Map() }));

// The role that sits above the clients: a Super Admin sees every client's data.
// Everyone else works inside the client(s) they were assigned to, with one exception: an Admin of the Default client (the company's own
// team, which also holds the events that existed before clients were added) sees every client's events and people too. That Admin still
// cannot create clients, change roles, email wording or platform settings, and cannot see or change a Super Admin account.
export const PLATFORM_ROLES = ['super_admin'];

async function loadGrants(userId) {
  const [rows, top, clients] = await Promise.all([
    db.rows(
      `select rp.permission, m.event_id
         from memberships m join role_permissions rp on rp.role_id = m.role_id
        where m.user_id = $1`,
      [userId]
    ),
    db.rows(
      `select distinct r.key from memberships m join roles r on r.id = m.role_id
        where m.user_id = $1 and m.event_id is null and r.key = any($2::text[])`,
      [userId, [...PLATFORM_ROLES, 'admin']]
    ),
    db.rows(
      `select cm.client_id, c.is_default from client_members cm join clients c on c.id = cm.client_id
        where cm.user_id = $1 and c.status = 'active'`,
      [userId]
    ),
  ]);
  const platform = top.some((t) => PLATFORM_ROLES.includes(t.key));
  const overview = !platform && top.some((t) => t.key === 'admin') && clients.some((c) => c.is_default);
  return { rows, platform, overview, clients: clients.map((c) => String(c.client_id).toLowerCase()) };
}

function grantsOf(userId) {
  const memo = perRequest().grants;
  const epoch = grantsEpoch();
  const hit = memo.get(userId);
  if (hit && hit.epoch === epoch) return hit.promise;
  const promise = loadGrants(userId);
  memo.set(userId, { epoch, promise });
  promise.catch(() => memo.delete(userId));
  return promise;
}

// Which client an event belongs to (read once per request).
async function clientOfEvent(eventId) {
  const memo = perRequest().events;
  const key = String(eventId).toLowerCase();
  if (!memo.has(key)) {
    memo.set(key, db.one('select client_id from events where id = $1', [key]).then((r) => (r ? String(r.client_id).toLowerCase() : null)).catch(() => null));
  }
  return memo.get(key);
}

// Does this user hold the permission? With no eventId, only organisation-wide roles count.
// With an eventId, organisation-wide roles and roles tied to that event both count.
// An organisation-wide role (Admin, Photographer...) only reaches the events of the client(s) the person works for.
// A Super Admin reaches every client.
export async function can(userId, permission, eventId = null) {
  const g = await grantsOf(userId);
  const want = eventId ? String(eventId).toLowerCase() : null;
  for (const r of g.rows) {
    if (r.permission !== permission) continue;
    if (r.event_id == null) {
      if (want === null || g.platform || g.overview) return true;
      if (g.clients.length && g.clients.includes(await clientOfEvent(want))) return true;
    } else if (want !== null && String(r.event_id).toLowerCase() === want) return true;
  }
  return false;
}

// All permissions a user holds anywhere (used to decide which menu links to show).
export async function userPermissions(userId) {
  return new Set((await grantsOf(userId)).rows.map((g) => g.permission));
}

// Events the user may use a permission for. Returns 'all' for a Super Admin or an Admin of the Default client.
// An organisation-wide role of anyone else returns the events of their client(s), plus any event they hold the permission for directly.
export async function eventScope(userId, permission) {
  const g = await grantsOf(userId);
  const rows = g.rows.filter((r) => r.permission === permission);
  const direct = rows.filter((r) => r.event_id !== null).map((r) => r.event_id);
  if (rows.some((r) => r.event_id === null)) {
    if (g.platform || g.overview) return 'all';
    if (!g.clients.length) return [...new Set(direct)];
    const own = await db.rows('select id from events where client_id = any($1::uuid[])', [g.clients]);
    return [...new Set([...direct, ...own.map((e) => e.id)])];
  }
  return direct;
}

// True when the person holds the permission through an organisation-wide role (such as Admin), whatever client they are in.
export async function orgWide(userId, permission) {
  return (await grantsOf(userId)).rows.some((g) => g.permission === permission && g.event_id == null);
}

// Super Admin: sees and manages every client, and is the only one who creates clients and changes roles and platform settings.
export async function isPlatformUser(userId) {
  return (await grantsOf(userId)).platform;
}

// Super Admin, or an Admin of the Default client: sees every client's events and people.
export async function seesAllClients(userId) {
  const g = await grantsOf(userId);
  return g.platform || g.overview;
}

// The clients a person works for: 'all' for someone who sees every client, otherwise the ids of their active clients.
export async function clientScope(userId) {
  const g = await grantsOf(userId);
  return g.platform || g.overview ? 'all' : g.clients;
}

// The same, as a value to hand to SQL: null means "every client", otherwise an array of ids.
//   select ... from events where ($1::uuid[] is null or client_id = any($1::uuid[]))
export async function clientFilter(userId) {
  const cs = await clientScope(userId);
  return cs === 'all' ? null : cs;
}

// The same, for lists that also hold entries tied to no client at all (the activity log, the list of sent emails). The Default client's Admin sees every
// client's entries there but not platform-only ones, so they get every client's id instead of null. Only the Super Admin gets null.
export async function clientFilterNoPlatform(userId) {
  const f = await clientFilter(userId);
  if (f !== null || (await isPlatformUser(userId))) return f;
  return (await db.rows('select id from clients')).map((r) => r.id);
}

// May this person act inside this client?
export async function canUseClient(userId, clientId) {
  if (!clientId) return false;
  const cs = await clientScope(userId);
  return cs === 'all' ? !!(await db.one(`select 1 as x from clients where id = $1 and status = 'active'`, [clientId])) : cs.includes(String(clientId).toLowerCase());
}

// The clients a person can choose from when creating an event or adding a team member (active ones only).
export async function clientChoices(userId) {
  const f = await clientFilter(userId);
  return db.rows(
    `select id, name, is_default from clients where status = 'active' and ($1::uuid[] is null or id = any($1::uuid[])) order by is_default desc, lower(name)`,
    [f]
  );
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
