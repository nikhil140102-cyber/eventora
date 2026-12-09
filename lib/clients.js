import { db } from './db.js';
import { slugify } from './format.js';
import { clientScope, isPlatformUser, seesAllClients } from './permissions.js';

// Clients: the separate customers of the platform. A Super Admin creates them and assigns admins to them.
// An admin, and every team member an admin adds, only ever sees the data of their own client(s).

export async function uniqueClientSlug(q, orgId, name) {
  const base = slugify(name) || 'client';
  let slug = base;
  for (let i = 2; await q.one('select 1 as x from clients where org_id = $1 and slug = $2', [orgId, slug]); i++) slug = `${base}-${i}`.slice(0, 64);
  return slug;
}

export async function getClient(id) {
  return db.one('select * from clients where id = $1', [id]);
}

// Every client with its numbers, for the Super Admin's Clients page.
export async function listClients() {
  return db.rows(
    `select c.*,
            (select count(*)::int from events e where e.client_id = c.id) as events,
            (select count(*)::int from client_members cm where cm.client_id = c.id) as members,
            (select count(*)::int from client_members cm join memberships m on m.user_id = cm.user_id join roles r on r.id = m.role_id
              where cm.client_id = c.id and r.key = 'admin' and m.event_id is null) as admins
       from clients c order by c.is_default desc, lower(c.name)`
  );
}

// The ids of every client a person is connected to: the ones they work for, the ones whose events they registered for,
// and the ones whose events they hold a role on. Used to decide whether an admin may manage that person.
export async function userConnections(userId) {
  const rows = await db.rows(
    `select client_id from client_members where user_id = $1
     union select e.client_id from registrations r join events e on e.id = r.event_id where r.user_id = $1
     union select e.client_id from memberships m join events e on e.id = m.event_id where m.user_id = $1`,
    [userId]
  );
  return rows.map((r) => String(r.client_id).toLowerCase());
}

// May this actor change this person (profile, password, status, roles)?
// A Super Admin may, and an Admin of the Default client may for anyone but a Super Admin; any other admin only for people who belong to their own client(s) and to no other. Someone connected to
// another client too (for example a guest who registered for two clients' events), someone with no client at all, and the
// Super Admin accounts can only be changed by a Super Admin.
export async function canManageUser(actorId, targetId) {
  if (actorId === targetId) return true;
  if (await isPlatformUser(actorId)) return true;
  if (await isPlatformUser(targetId)) return false;
  const mine = await clientScope(actorId);
  if (mine === 'all') return true; // an Admin of the Default client works across every client, but never on a Super Admin
  const theirs = await userConnections(targetId);
  return theirs.length > 0 && theirs.every((c) => mine.includes(c));
}

// SQL for "people this admin may see and manage" (alias u): at least one tie to the given clients and no tie to any other client.
// n is the number of the query parameter that holds the array of client ids.
export function manageableUsersSql(n, alias = 'u') {
  const a = alias;
  const tie = (cmp) => `(
    exists (select 1 from client_members cm where cm.user_id = ${a}.id and cm.client_id ${cmp})
    or exists (select 1 from registrations rg join events ev on ev.id = rg.event_id where rg.user_id = ${a}.id and ev.client_id ${cmp})
    or exists (select 1 from memberships mm join events ev2 on ev2.id = mm.event_id where mm.user_id = ${a}.id and ev2.client_id ${cmp}))`;
  return `(${tie(`= any($${n}::uuid[])`)} and not ${tie(`<> all($${n}::uuid[])`)})`;
}

// SQL for "this audit entry belongs to one of these clients" (alias a = audit_log). n is the number of the query parameter holding the
// array of client ids. An entry belongs to a client when the event it is about does. Entries that are not about an event belong to a client
// when it is about that client itself, when the person who did it works for the client, or when it changed a person the client manages.
export function auditInClientsSql(n) {
  const mine = `$${n}::uuid[]`;
  const rel = `coalesce(
      case when a.entity = 'event' then (select ev0.id from events ev0 where ev0.id::text = a.entity_id) end,
      (select ev1.id from events ev1 where ev1.id::text = a.detail->>'event_id'),
      (select x.event_id from registrations x where a.entity = 'registration' and x.id::text = a.entity_id),
      (select x.event_id from guests x where a.entity = 'guest' and x.id::text = a.entity_id),
      (select x.event_id from polls x where a.entity = 'poll' and x.id::text = a.entity_id),
      (select x.event_id from travel_options x where a.entity = 'travel_option' and x.id::text = a.entity_id))`;
  return `(
    (${rel} is not null and exists (select 1 from events evx where evx.id = ${rel} and evx.client_id = any(${mine})))
    or (${rel} is null and (
      (a.entity = 'client' and a.entity_id in (select cid::text from unnest(${mine}) cid))
      or exists (select 1 from client_members acm where acm.user_id = a.actor_id and acm.client_id = any(${mine}))
      or (a.entity = 'user' and exists (select 1 from users tu0 where tu0.id::text = a.entity_id and ${manageableUsersSql(n, 'tu0')}))
    ))
  )`;
}

// Put a person inside a client (no-op if they already are).
export async function addClientMember(q, clientId, userId, addedBy = null) {
  await q.query(`insert into client_members (client_id, user_id, added_by) values ($1,$2,$3) on conflict do nothing`, [clientId, userId, addedBy]);
}

// The client an event belongs to.
export async function clientOfEvent(eventId) {
  const r = await db.one('select client_id from events where id = $1', [eventId]);
  return r ? r.client_id : null;
}

// The client to use when none was chosen: the person's only client, or null when they have several (they must choose).
export async function onlyClientOf(userId) {
  const cs = await clientScope(userId);
  if (cs === 'all') return null;
  return cs.length === 1 ? cs[0] : null;
}

export { isPlatformUser, seesAllClients };

// Moves an existing event into another client (Super Admin only: the action checks that). Everything that hangs off the event
// (registrations, guests, plan, documents, polls, emails) moves with it. People who worked on it for the old client are the one thing that must NOT
// move: a team member given a role on this event (photographer, desk, vendor, partner...) who does not belong to the new client loses that access,
// otherwise the old client's people could still open the new client's event. Guests (the attendee role) keep their own registrations.
// `t` is a db.tx handle. Returns how many team roles were taken away.
export async function reassignEvent(t, eventId, clientId) {
  await t.query('update events set client_id = $2 where id = $1', [eventId, clientId]);
  const gone = await t.rows(
    `delete from memberships m using roles r
      where m.event_id = $1 and r.id = m.role_id and r.key not in ('attendee','super_admin')
        and not exists (select 1 from client_members cm where cm.user_id = m.user_id and cm.client_id = $2)
        and not exists (select 1 from memberships pm join roles pr on pr.id = pm.role_id where pm.user_id = m.user_id and pm.event_id is null and pr.key = 'super_admin')
      returning m.user_id`,
    [eventId, clientId]
  );
  await t.query('update email_log set client_id = $2 where event_id = $1', [eventId, clientId]);
  return { removedRoles: gone.length, removedPeople: new Set(gone.map((g) => g.user_id)).size };
}
