'use server';

import { redirect } from 'next/navigation';
import { db } from '@/lib/db.js';
import { guardPlatform } from '@/lib/guard.js';
import { str, url } from '@/lib/guard.js';
import { isEmail, isUuid } from '@/lib/format.js';
import { getOrg } from '@/lib/permissions.js';
import { audit } from '@/lib/audit.js';
import { hashPassword, randomPassword } from '@/lib/passwords.js';
import { issueTemporaryLogin, setChosenPassword } from '@/lib/credentials.js';
import { appUrl, sendTemplate } from '@/lib/mail.js';
import { addClientMember, reassignEvent, uniqueClientSlug } from '@/lib/clients.js';

// Every export here is callable from the browser, so each one checks that the person is a Super Admin.

const LIST = '/admin/clients';
const here = (id, params = {}) => url(`${LIST}/${id}`, params);

async function loadClient(id) {
  if (!isUuid(id)) redirect(LIST);
  const c = await db.one('select * from clients where id = $1', [id]);
  if (!c) redirect(LIST);
  return c;
}

export async function createClient(formData) {
  const actor = await guardPlatform();
  const name = str(formData, 'name').slice(0, 120);
  if (!name) redirect(url(LIST, { error: 'Please enter the client\'s name.' }));
  const email = str(formData, 'contact_email').toLowerCase();
  if (email && !isEmail(email)) redirect(url(LIST, { error: 'That contact email does not look right.' }));
  const org = await getOrg();
  const slug = await uniqueClientSlug(db, org.id, name);
  const row = await db.one(
    `insert into clients (org_id, name, slug, contact_name, contact_email, notes, created_by) values ($1,$2,$3,$4,$5,$6,$7) returning id`,
    [org.id, name, slug, str(formData, 'contact_name').slice(0, 120), email, str(formData, 'notes').slice(0, 2000), actor.id]
  );
  await audit(db, actor.id, 'client.created', 'client', row.id, { name });
  redirect(here(row.id, { notice: `${name} created. Add its admin below: that person will run the client's events and see nothing of any other client.` }));
}

export async function updateClient(formData) {
  const actor = await guardPlatform();
  const c = await loadClient(str(formData, 'id'));
  const name = str(formData, 'name').slice(0, 120);
  if (!name) redirect(here(c.id, { error: 'Please enter the client\'s name.' }));
  const email = str(formData, 'contact_email').toLowerCase();
  if (email && !isEmail(email)) redirect(here(c.id, { error: 'That contact email does not look right.' }));
  await db.query('update clients set name=$2, contact_name=$3, contact_email=$4, notes=$5 where id=$1', [c.id, name, str(formData, 'contact_name').slice(0, 120), email, str(formData, 'notes').slice(0, 2000)]);
  await audit(db, actor.id, 'client.updated', 'client', c.id, { name });
  redirect(here(c.id, { notice: 'Client saved.' }));
}

// Archive hides the client from its admins (nobody can open its events from the admin area) and keeps all its data. Restore brings it back.
export async function setClientStatus(formData) {
  const actor = await guardPlatform();
  const c = await loadClient(str(formData, 'id'));
  const status = str(formData, 'status');
  if (!['active', 'archived'].includes(status)) redirect(here(c.id));
  if (c.is_default && status === 'archived') redirect(here(c.id, { error: 'The Default client holds the events that existed before clients were added, so it cannot be archived.' }));
  await db.query('update clients set status = $2 where id = $1', [c.id, status]);
  await audit(db, actor.id, status === 'archived' ? 'client.archived' : 'client.restored', 'client', c.id, { name: c.name });
  redirect(here(c.id, { notice: status === 'archived' ? `${c.name} is archived. Its admins can no longer open it. Nothing was deleted.` : `${c.name} is active again.` }));
}

export async function deleteClient(formData) {
  const actor = await guardPlatform();
  const c = await loadClient(str(formData, 'id'));
  if (c.is_default) redirect(here(c.id, { error: 'The Default client cannot be deleted.' }));
  const n = (await db.one('select count(*)::int as n from events where client_id = $1', [c.id])).n;
  if (n > 0) redirect(here(c.id, { error: `${c.name} still has ${n} ${n === 1 ? 'event' : 'events'}. Archive the client instead, or move the events first.` }));
  await db.query('delete from clients where id = $1', [c.id]);
  await audit(db, actor.id, 'client.deleted', 'client', c.id, { name: c.name });
  redirect(url(LIST, { notice: `${c.name} deleted.` }));
}

// An Admin who also works for the Default client sees every client, so that never happens by accident: the Default client's Admin is made on purpose
// ("Make an Admin of Default client"). Returns the reason to refuse, or null.
async function overviewConflict(userId, client, asAdmin, who) {
  if (!client.is_default && asAdmin && (await db.one(`select 1 as x from client_members cm join clients d on d.id = cm.client_id where cm.user_id = $1 and d.is_default limit 1`, [userId]))) {
    return `${who} works for the Default client, and an Admin of the Default client sees every client. Remove them from the Default client first (open their page under Users), then make them an Admin of ${client.name}.`;
  }
  if (client.is_default && !asAdmin && (await db.one(`select 1 as x from memberships m join roles r on r.id = m.role_id where m.user_id = $1 and m.event_id is null and r.key = 'admin' limit 1`, [userId]))) {
    return `${who} is an Admin, so adding them to the Default client would let them see every client. If you want that, choose "Make an Admin of ${client.name}".`;
  }
  return null;
}

// Give someone the Admin role for this client. A new email gets an account (a temporary login is emailed, or set a password here).
// An existing person keeps their account and is added to the client; one person may be the admin of several clients.
export async function addClientAdmin(formData) {
  const actor = await guardPlatform();
  const c = await loadClient(str(formData, 'client_id'));
  const email = str(formData, 'email').toLowerCase();
  const name = str(formData, 'full_name');
  if (!isEmail(email)) redirect(here(c.id, { error: 'Please enter a valid email.' }));
  const chosen = formData.get('password') ? String(formData.get('password')) : '';
  if (chosen && chosen.length < 8) redirect(here(c.id, { error: 'The password must be at least 8 characters.' }));
  const org = await getOrg();
  const role = await db.one(`select id, name from roles where key = 'admin'`);
  if (!role) redirect(here(c.id, { error: 'The Admin role is not set up yet. Open any page once, then try again.' }));
  let user = await db.one('select id, email, full_name from users where lower(email) = $1', [email]);
  const isNew = !user;
  if (isNew && !name) redirect(here(c.id, { error: 'Please enter the admin\'s name.' }));
  if (user) {
    const top = await db.one(`select 1 as x from memberships m join roles r on r.id = m.role_id where m.user_id = $1 and r.key = 'super_admin' limit 1`, [user.id]);
    if (top) redirect(here(c.id, { error: 'That account is a Super Admin. They already see every client, so they do not need to be assigned.' }));
    const why = await overviewConflict(user.id, c, true, user.full_name || user.email);
    if (why) redirect(here(c.id, { error: why }));
  } else {
    user = await db.one(
      `insert into users (email, password_hash, full_name, status, source, must_change_password)
       values ($1,$2,$3,'active','admin_created',true) returning id, email, full_name`,
      [email, await hashPassword(randomPassword()), name]
    );
  }
  await db.tx(async (t) => {
    await t.query(`insert into memberships (user_id, role_id, org_id, event_id, granted_by) values ($1,$2,$3,null,$4) on conflict do nothing`, [user.id, role.id, org.id, actor.id]);
    await addClientMember(t, c.id, user.id, actor.id);
    await audit(t, actor.id, 'client.admin_added', 'user', user.id, { name: c.name, client_id: c.id, new_account: isNew });
  });
  if (isNew && chosen) {
    await setChosenPassword(user.id, chosen);
    await sendTemplate('user_invite_set', user.email, { name: user.full_name || user.email, email: user.email, role: role.name, login_url: `${appUrl()}/login` });
  } else if (isNew) await issueTemporaryLogin(user, 'user_invite', { role: role.name });
  redirect(here(c.id, { notice: isNew ? `${email} is now an Admin of ${c.name}. ${chosen ? 'The password you set is active.' : 'A temporary login was emailed.'}` : `${email} is now also an Admin of ${c.name}.` }));
}

// Give a person who already has an account a place in this client (the Super Admin's call): as an Admin of it, or as a team member who keeps the roles
// they already have (a photographer, an intern...), which then reach this client's events. One person may work for several clients.
export async function assignClientPerson(formData) {
  const actor = await guardPlatform();
  const c = await loadClient(str(formData, 'client_id'));
  const as = str(formData, 'as') === 'admin' ? 'admin' : 'team';
  const userId = str(formData, 'user_id');
  const back = (params) => (str(formData, 'back') === 'user' && isUuid(userId) ? url(`/admin/users/${userId}`, params) : here(c.id, params));
  if (c.status !== 'active') redirect(back({ error: `${c.name} is archived. Restore it first.` }));
  if (!isUuid(userId)) redirect(back({ error: 'Please choose a person.' }));
  const user = await db.one('select id, email, full_name, status from users where id = $1', [userId]);
  if (!user) redirect(back({ error: 'That person was not found.' }));
  const who = user.full_name || user.email;
  if (await db.one(`select 1 as x from memberships m join roles r on r.id = m.role_id where m.user_id = $1 and r.key = 'super_admin' limit 1`, [user.id])) {
    redirect(back({ error: `${who} is a Super Admin. They already see every client, so they do not need to be assigned.` }));
  }
  const org = await getOrg();
  if (as === 'team' && !(await db.one(`select 1 as x from memberships m join roles r on r.id = m.role_id where m.user_id = $1 and r.key <> 'attendee' limit 1`, [user.id]))) {
    redirect(back({ error: `${who} has no team role yet. Give them a role on the Users page first, or assign them as an Admin.` }));
  }
  const admin = as === 'admin' ? await db.one(`select id from roles where key = 'admin'`) : null;
  if (as === 'admin' && !admin) redirect(back({ error: 'The Admin role is not set up yet. Open any page once, then try again.' }));
  const why = await overviewConflict(user.id, c, as === 'admin', who);
  if (why) redirect(back({ error: why }));
  const already = !!(await db.one('select 1 as x from client_members where client_id = $1 and user_id = $2', [c.id, user.id]));
  const elsewhere = (await db.one(`select string_agg(c2.name, ', ' order by c2.name) as names from client_members x join clients c2 on c2.id = x.client_id where x.user_id = $1 and x.client_id <> $2`, [user.id, c.id]))?.names || '';
  await db.tx(async (t) => {
    if (admin) await t.query(`insert into memberships (user_id, role_id, org_id, event_id, granted_by) values ($1,$2,$3,null,$4) on conflict do nothing`, [user.id, admin.id, org.id, actor.id]);
    await addClientMember(t, c.id, user.id, actor.id);
    await audit(t, actor.id, 'client.person_added', 'user', user.id, { name: c.name, client_id: c.id, as });
  });
  const verb = already && as === 'team' ? 'already works for' : as === 'admin' ? 'is now an Admin of' : 'now works for';
  const tail = `${as === 'team' && !already ? ' with the roles they already have' : ''}.`
    + (elsewhere && !already ? ` They also work for ${elsewhere}, so only a Super Admin or the Default admin can manage them. Remove them from ${elsewhere} on their page if ${c.name} should be their only client.` : '')
    + (c.is_default && as === 'admin' ? ' As an Admin of the Default client they see every client.' : '');
  redirect(back({ notice: `${who} ${verb} ${c.name}${tail}` }));
}

// Take a person out of this client. Their account stays, but they can no longer see anything of this client: that includes any role they were
// given on one of its events. (Guests keep their own registrations.) Roles on other clients' events are not touched.
export async function removeClientMember(formData) {
  const actor = await guardPlatform();
  const c = await loadClient(str(formData, 'client_id'));
  const userId = str(formData, 'user_id');
  if (!isUuid(userId)) redirect(here(c.id));
  const u = await db.one('select id, email, full_name from users where id = $1', [userId]);
  const gone = await db.tx(async (t) => {
    await t.query('delete from client_members where client_id = $1 and user_id = $2', [c.id, userId]);
    return t.rows(
      `delete from memberships m using roles r, events e
        where m.user_id = $2 and e.id = m.event_id and e.client_id = $1 and r.id = m.role_id and r.key <> 'attendee'
        returning m.id`,
      [c.id, userId]
    );
  });
  await audit(db, actor.id, 'client.member_removed', 'user', userId, { name: c.name, client_id: c.id, event_roles_removed: gone.length });
  const msg = `${u?.full_name || u?.email || 'That person'} was removed from ${c.name}.${gone.length ? ` Their ${gone.length === 1 ? 'role' : 'roles'} on ${c.name}'s events ${gone.length === 1 ? 'was' : 'were'} removed too.` : ''}`;
  redirect(str(formData, 'back') === 'user' ? url(`/admin/users/${userId}`, { notice: msg }) : here(c.id, { notice: msg }));
}

// Move events that already exist into a client (ticked on the client's page, or one from the event's own page). Only the Super Admin can:
// an admin must never be able to pull an event into, or push one out of, a client. The previous client loses each event at once.
export async function moveEventToClient(formData) {
  const actor = await guardPlatform();
  const target = await loadClient(str(formData, 'client_id'));
  const ids = [...new Set(formData.getAll('event_id').map((v) => String(v).trim()).filter(isUuid))];
  const found = ids.length ? await db.rows('select id, slug, title, client_id from events where id = any($1::uuid[])', [ids]) : [];
  const single = found.length === 1 ? found[0] : null;
  const back = (params) => (str(formData, 'back') === 'event' && single ? url(`/admin/events/${single.slug}`, params) : here(target.id, params));
  if (!found.length) redirect(here(target.id, { error: 'Please choose the event to move.' }));
  if (target.status !== 'active') redirect(back({ error: `${target.name} is archived. Restore it before moving an event into it.` }));
  const moving = found.filter((e) => e.client_id !== target.id);
  if (!moving.length) redirect(back({ notice: single ? `${single.title} already belongs to ${target.name}.` : `Those events already belong to ${target.name}.` }));
  const fromIds = [...new Set(moving.map((e) => e.client_id))];
  const fromRows = await db.rows('select id, name from clients where id = any($1::uuid[]) order by name', [fromIds]);
  const fromName = (id) => fromRows.find((c) => c.id === id)?.name || 'the previous client';
  let people = 0;
  for (const ev of moving) {
    const r = await db.tx((t) => reassignEvent(t, ev.id, target.id));
    people += r.removedPeople;
    await audit(db, actor.id, 'event.client_changed', 'event', ev.id, { event_id: ev.id, title: ev.title, to: target.name, from_client: ev.client_id, team_roles_removed: r.removedRoles });
  }
  const lost = people ? ` ${people} ${people === 1 ? 'person' : 'people'} who worked on ${moving.length === 1 ? 'it' : 'them'} for ${moving.length === 1 ? fromName(moving[0].client_id) : 'their previous clients'} no longer ${people === 1 ? 'has' : 'have'} access.` : '';
  const left = moving.length === 1 ? `${fromName(moving[0].client_id)} can no longer see it.` : `${fromRows.map((c) => c.name).join(' and ')} can no longer see ${moving.length === 1 ? 'it' : 'them'}.`;
  redirect(back({ notice: `${moving.length === 1 ? `${moving[0].title} now belongs to` : `${moving.length} events now belong to`} ${target.name}. ${left}${lost}` }));
}
