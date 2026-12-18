'use server';

import { redirect } from 'next/navigation';
import { db } from '@/lib/db.js';
import { guard, str, url } from '@/lib/guard.js';
import { audit } from '@/lib/audit.js';
import { hashPassword } from '@/lib/passwords.js';
import { isEmail, isUuid } from '@/lib/format.js';
import { MAIL_KEYS, MAIL_PRESETS, forgetMailConfig } from '@/lib/mail.js';
import { runMailTest } from '@/lib/mailtest.js';
import { openText, sealText } from '@/lib/secretbox.js';
import { getSetting } from '@/lib/settings.js';

// Every export here is callable from the browser, so each one checks its own permission.

export async function savePlatformSettings(formData) {
  const actor = await guard('platform.manage');
  const name = str(formData, 'org_name');
  const days = Number(str(formData, 'document_retention_days'));
  if (!name) redirect(url('/admin/platform', { error: 'Please enter the organisation name.' }));
  if (!Number.isInteger(days) || days < 1 || days > 365) redirect(url('/admin/platform', { error: 'Keep documents for between 1 and 365 days after the event.' }));
  // The Bin days: a form without the box (an older page) leaves the saved number alone.
  const binRaw = formData.get('bin_days');
  const binDaysNow = binRaw === null ? Number(await getSetting('bin_days')) || 30 : Number(String(binRaw).trim());
  if (!Number.isInteger(binDaysNow) || binDaysNow < 1 || binDaysNow > 365) redirect(url('/admin/platform', { error: 'Keep deleted events in the Bin for between 1 and 365 days.' }));
  await db.tx(async (t) => {
    await t.query('update organizations set name = $1 where id = (select id from organizations order by created_at limit 1)', [name]);
    await setSettingTx(t, 'document_retention_days', String(days), actor.id);
    await setSettingTx(t, 'bin_days', String(binDaysNow), actor.id);
    await setSettingTx(t, 'public_registration_enabled', formData.get('public_registration_enabled') === 'on' ? '1' : '0', actor.id);
    await setSettingTx(t, 'sync_api_enabled', formData.get('sync_api_enabled') === 'on' ? '1' : '0', actor.id);
    await setSettingTx(t, 'audit_show_super', formData.get('audit_show_super') === 'on' ? '1' : '0', actor.id);
    await audit(t, actor.id, 'platform.settings_saved', 'platform', 'settings', {
      document_retention_days: days,
      bin_days: binDaysNow,
      public_registration_enabled: formData.get('public_registration_enabled') === 'on',
      sync_api_enabled: formData.get('sync_api_enabled') === 'on',
      audit_show_super: formData.get('audit_show_super') === 'on',
    });
  });
  redirect(url('/admin/platform', { notice: 'Platform settings saved.' }));
}

// The Email card on the Platform page: who sends the app's email, and with what login. Super Admin only.
// The password or API key is stored encrypted and is never shown again; leaving the box empty keeps the saved one (unless the service was changed).
export async function saveMailSettings(formData) {
  const actor = await guard('platform.manage');
  const back = (p) => redirect(url('/admin/platform', p));
  const service = str(formData, 'mail_service');
  if (service && service !== 'off' && !MAIL_PRESETS[service]) back({ error: 'Choose one of the email services in the list.' });
  const saved = Object.fromEntries((await db.rows('select key, value from platform_settings where key = any($1)', [MAIL_KEYS])).map((r) => [r.key, r.value]));

  // "Use the server's settings": forget everything entered here, including the password.
  if (!service) {
    await db.tx(async (t) => {
      await t.query('delete from platform_settings where key = any($1)', [MAIL_KEYS]);
      await audit(t, actor.id, 'platform.mail_saved', 'platform', 'mail', { cleared: true });
    });
    forgetMailConfig();
    back({ notice: 'Email settings cleared. Eventora now uses the email settings of the server (RESEND_API_KEY or SMTP_URL), if there are any.' });
  }

  const v = {
    mail_service: service,
    mail_from_name: str(formData, 'mail_from_name').replace(/[\r\n<>"]+/g, ' ').trim().slice(0, 80),
    mail_from_email: str(formData, 'mail_from_email').toLowerCase(),
    mail_reply_to: str(formData, 'mail_reply_to').toLowerCase(),
    mail_username: str(formData, 'mail_username').replace(/[\r\n]+/g, ''),
    mail_host: str(formData, 'mail_host').toLowerCase(),
    mail_port: str(formData, 'mail_port'),
    mail_security: str(formData, 'mail_security'),
    mail_per_minute: str(formData, 'mail_per_minute'),
  };
  let secret = String(formData.get('mail_secret') ?? '').replace(/[\r\n]+/g, '').trim();
  if (service === 'gmail') secret = secret.replace(/\s+/g, ''); // Google shows app passwords in groups of four

  if (service === 'off') {
    await db.tx(async (t) => {
      await setSettingTx(t, 'mail_service', 'off', actor.id);
      await audit(t, actor.id, 'platform.mail_saved', 'platform', 'mail', { service: 'nothing (emails are only saved)' });
    });
    forgetMailConfig();
    back({ notice: 'Sending is switched off. Emails are only saved in the Emails list.' });
  }

  const preset = MAIL_PRESETS[service];
  if (!isEmail(v.mail_from_email)) back({ error: 'Enter the email address the emails are sent from.' });
  if (v.mail_reply_to && !isEmail(v.mail_reply_to)) back({ error: 'The reply-to address does not look like an email address.' });
  if (service === 'smtp') {
    if (!/^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$/.test(v.mail_host)) back({ error: 'Enter the mail server address, for example smtp.yourcompany.com.' });
    const port = v.mail_port ? Number(v.mail_port) : 587;
    if (!Number.isInteger(port) || port < 1 || port > 65535) back({ error: 'The port must be a number between 1 and 65535 (usually 587 or 465).' });
    v.mail_port = String(port);
    if (!['ssl', 'starttls', 'plain'].includes(v.mail_security)) v.mail_security = 'starttls';
  } else { v.mail_host = ''; v.mail_port = ''; v.mail_security = ''; }
  if (v.mail_per_minute) {
    const n = Number(v.mail_per_minute);
    if (!Number.isInteger(n) || n < 0 || n > 600) back({ error: 'Emails per minute must be a whole number from 0 to 600 (leave empty for the usual limit of this service).' });
    v.mail_per_minute = String(n || '');
  }
  // An SMTP login is optional only for "Other mail server"; Outlook and Gmail always need it, and the username is the From address unless another is given.
  const needsLogin = service !== 'smtp' || Boolean(v.mail_username);
  const keepable = saved.mail_service === service && saved.mail_secret && openText(saved.mail_secret) !== null;
  if (service === 'resend' || needsLogin) {
    if (!secret && !keepable) back({ error: `Enter the ${preset.secretLabel.toLowerCase()}${saved.mail_service && saved.mail_service !== service ? ' for the new service (the saved one belongs to another service)' : ''}.` });
  }
  if (service === 'resend' && secret && !/^re_/.test(secret)) back({ error: 'A Resend API key starts with re_ . Copy it again from Resend > API Keys.' });

  await db.tx(async (t) => {
    for (const [k, val] of Object.entries(v)) await setSettingTx(t, k, val, actor.id);
    if (secret) await setSettingTx(t, 'mail_secret', sealText(secret), actor.id);
    else if (!(service === 'resend' || needsLogin)) await t.query(`delete from platform_settings where key = 'mail_secret'`);
    await audit(t, actor.id, 'platform.mail_saved', 'platform', 'mail', { service: preset.label, from: v.mail_from_email });
  });
  forgetMailConfig();
  if (formData.get('then') === 'test') {
    const r = await runMailTest(actor);
    back(r.error ? { error: `Saved. ${r.error}` } : { notice: `Email settings saved. ${r.notice}` });
  }
  back({ notice: `Email settings saved. Eventora will send through ${preset.label}. Press "Save and send me a test email" to check it.` });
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
