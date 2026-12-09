'use server';

import { redirect } from 'next/navigation';
import { db } from '@/lib/db.js';
import { guard, str, url } from '@/lib/guard.js';
import { audit } from '@/lib/audit.js';
import { hashPassword } from '@/lib/passwords.js';
import { isUuid } from '@/lib/format.js';

// Every export here is callable from the browser, so each one checks its own permission.

export async function savePlatformSettings(formData) {
  const actor = await guard('platform.manage');
  const name = str(formData, 'org_name');
  const days = Number(str(formData, 'document_retention_days'));
  if (!name) redirect(url('/admin/platform', { error: 'Please enter the organisation name.' }));
  if (!Number.isInteger(days) || days < 1 || days > 365) redirect(url('/admin/platform', { error: 'Keep documents for between 1 and 365 days after the event.' }));
  await db.tx(async (t) => {
    await t.query('update organizations set name = $1 where id = (select id from organizations order by created_at limit 1)', [name]);
    await setSettingTx(t, 'document_retention_days', String(days), actor.id);
    await setSettingTx(t, 'public_registration_enabled', formData.get('public_registration_enabled') === 'on' ? '1' : '0', actor.id);
    await setSettingTx(t, 'sync_api_enabled', formData.get('sync_api_enabled') === 'on' ? '1' : '0', actor.id);
    await setSettingTx(t, 'audit_show_super', formData.get('audit_show_super') === 'on' ? '1' : '0', actor.id);
    await audit(t, actor.id, 'platform.settings_saved', 'platform', 'settings', {
      document_retention_days: days,
      public_registration_enabled: formData.get('public_registration_enabled') === 'on',
      sync_api_enabled: formData.get('sync_api_enabled') === 'on',
      audit_show_super: formData.get('audit_show_super') === 'on',
    });
  });
  redirect(url('/admin/platform', { notice: 'Platform settings saved.' }));
}

async function setSettingTx(t, key, value, userId) {
  await t.query(
    `insert into platform_settings (key, value, updated_by, updated_at) values ($1,$2,$3,now())
     on conflict (key) do update set value = excluded.value, updated_by = excluded.updated_by, updated_at = now()`,
    [key, value, userId]
  );
}

// Three logins for trying the other views (Event manager, Client view-only, Cab / hotel vendor), on whichever database this is.
// Super Admin only. The password is chosen by the Super Admin (it is never shown or sent in a link). Running it again resets the password
// and re-activates the logins. Remove or deactivate them from the Users screen when you have finished testing.
export async function createTestLogins(formData) {
  const actor = await guard('platform.manage');
  const back = (p) => redirect(url('/admin/platform', p));
  const password = String(formData.get('test_password') ?? '');
  const eventId = str(formData, 'event_id');
  if (password.length < 10) back({ error: 'Choose a password of at least 10 characters for the test logins.' });
  const ev = isUuid(eventId) ? await db.one('select id, title, client_id from events where id = $1', [eventId]) : null;
  if (!ev) back({ error: 'Choose the event the registration desk login is for.' });
  const org = await db.one('select id from organizations order by created_at limit 1');
  const roles = Object.fromEntries((await db.rows(`select id, key from roles where key in ('admin','reception')`)).map((r) => [r.key, r.id]));
  if (!roles.admin || !roles.reception) back({ error: 'The roles are not set up yet. Open any page once, then try again.' });
  const hash = await hashPassword(password);
  const people = [
    ['test.admin@eventora.test', 'Test Admin', 'admin', null],
    ['test.reception@eventora.test', 'Test Registration desk', 'reception', ev.id],
  ];
  await db.tx(async (t) => {
    for (const [email, name, roleKey, eventScope] of people) {
      let u = await t.one('select id from users where lower(email) = $1', [email]);
      if (u) await t.query(`update users set password_hash = $2, status = 'active', must_change_password = false, temp_credential_expires_at = null, updated_at = now() where id = $1`, [u.id, hash]);
      else u = await t.one(`insert into users (email, password_hash, full_name, status, source, must_change_password) values ($1,$2,$3,'active','admin_created',false) returning id`, [email, hash, name]);
      await t.query('delete from memberships where user_id = $1', [u.id]);
      await t.query('insert into memberships (user_id, role_id, org_id, event_id) values ($1,$2,$3,$4)', [u.id, roles[roleKey], org.id, eventScope]);
      // Test people work inside the event's client, like any other team member.
      await t.query('delete from client_members where user_id = $1', [u.id]);
      await t.query('insert into client_members (client_id, user_id, added_by) values ($1,$2,$3)', [ev.client_id, u.id, actor.id]);
    }
    await audit(t, actor.id, 'platform.test_logins', 'event', ev.id, {});
  });
  back({ notice: `Test logins are ready for "${ev.title}": test.admin@eventora.test and test.reception@eventora.test, all with the password you chose.` });
}
