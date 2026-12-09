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
import { addClientMember, uniqueClientSlug } from '@/lib/clients.js';

// Every export here is callable from the browser, so each one checks that the person is a Super Admin (or Owner).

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
    const top = await db.one(`select 1 as x from memberships m join roles r on r.id = m.role_id where m.user_id = $1 and r.key in ('super_admin','owner') limit 1`, [user.id]);
    if (top) redirect(here(c.id, { error: 'That account is a Super Admin or Owner. They already see every client, so they do not need to be assigned.' }));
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

// Take a person out of this client. Their account and roles stay, but they can no longer see anything of this client.
export async function removeClientMember(formData) {
  const actor = await guardPlatform();
  const c = await loadClient(str(formData, 'client_id'));
  const userId = str(formData, 'user_id');
  if (!isUuid(userId)) redirect(here(c.id));
  const u = await db.one('select id, email, full_name from users where id = $1', [userId]);
  await db.query('delete from client_members where client_id = $1 and user_id = $2', [c.id, userId]);
  await audit(db, actor.id, 'client.member_removed', 'user', userId, { name: c.name, client_id: c.id });
  redirect(here(c.id, { notice: `${u?.full_name || u?.email || 'That person'} was removed from ${c.name}.` }));
}
