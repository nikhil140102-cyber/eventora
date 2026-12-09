'use server';

import { redirect } from 'next/navigation';
import { db } from '@/lib/db.js';
import { guard, str, url } from '@/lib/guard.js';
import { fmt, isEmail, isUuid, joinLink, whereText } from '@/lib/format.js';
import { can } from '@/lib/permissions.js';
import { audit } from '@/lib/audit.js';
import { hashPassword, randomPassword, TEMP_PASSWORD_HOURS } from '@/lib/passwords.js';
import { appUrl, render, sendEmail } from '@/lib/mail.js';

// Every export here is callable from the browser, so each one checks its own permission.

const MAX_RECIPIENTS = 500;

const GROUP_SQL = {
  all: `r.status not in ('cancelled','rejected')`,
  confirmed: `r.status = 'confirmed'`,
  pending: `r.status = 'pending'`,
  waitlisted: `r.status = 'waitlisted'`,
  not_checked_in: `r.status in ('confirmed','pending') and r.checked_in_at is null`,
  checked_in: `r.status = 'attended'`,
  rejected: `r.status = 'rejected'`,
  no_documents: `r.status in ('confirmed','attended') and not exists (select 1 from guest_documents d where d.registration_id = r.id)`,
};

export async function sendBulkEmail(formData) {
  const id = str(formData, 'event_id');
  const e = isUuid(id) ? await db.one('select * from events where id = $1', [id]) : null;
  if (!e) redirect('/forbidden');
  const actor = await guard('email.send', e.id);
  const here = `/admin/events/${e.slug}/email`;
  const keep = { template: str(formData, 'template') };
  const fail = (msg) => redirect(url(here, { ...keep, error: msg }));

  const subject = str(formData, 'subject');
  const body = String(formData.get('body') ?? '').trim();
  if (!subject || !body) fail('Please write a subject and a message.');
  const group = str(formData, 'group');
  const mode = str(formData, 'mode') === 'test' ? 'test' : 'send';
  const needsPassword = /\{\{\s*password\s*\}\}/.test(subject + body);
  if (needsPassword && !(await can(actor.id, 'registration.resend_login', e.id))) fail('You do not have permission to send logins.');

  const baseVars = {
    event: e.title,
    date: e.starts_at ? fmt(e.starts_at, e.timezone) : 'To be announced',
    venue: whereText(e, 'To be announced'),
    join_link: joinLink(e),
    login_url: `${appUrl()}/login`,
    register_url: `${appUrl()}/e/${e.slug}`,
    review_url: e.google_review_url || '',
    forgot_url: `${appUrl()}/forgot-password`,
  };

  if (mode === 'test') {
    const vars = { ...baseVars, name: actor.full_name || 'there', email: actor.email, company: 'Sample Co', status: 'confirmed', password: 'Sample1234', expires: fmt(new Date(Date.now() + TEMP_PASSWORD_HOURS * 3600 * 1000)) };
    await sendEmail({ to: actor.email, subject: `[TEST] ${render(subject, vars)}`, body: render(body, vars), templateKey: 'bulk_test', eventId: e.id });
    redirect(url(here, { ...keep, notice: `Test sent to ${actor.email}. Your own password was not changed. On localhost, open /dev/mailbox to read it.` }));
  }

  // Who gets it: a group of registrations, or the guest list, plus any extra addresses typed in.
  let people = [];
  if (group === 'guests') {
    people = (await db.rows(`select full_name, email from guests where event_id = $1 and email <> '' order by full_name`, [e.id]))
      .map((g) => ({ email: g.email.toLowerCase(), name: g.full_name, kind: 'guest' }));
  } else if (GROUP_SQL[group]) {
    people = (await db.rows(
      `select u.id as user_id, u.email, u.full_name, u.company, u.last_login_at, r.status,
              exists (select 1 from memberships m join roles ro on ro.id = m.role_id where m.user_id = u.id and ro.key <> 'attendee') as team
         from registrations r join users u on u.id = r.user_id
        where r.event_id = $1 and u.status = 'active' and ${GROUP_SQL[group]} order by u.full_name`,
      [e.id]
    )).map((u) => ({ ...u, email: u.email.toLowerCase(), name: u.full_name, kind: 'user' }));
  } else if (group !== 'none') fail('Please choose who to send to.');
  const extras = [...new Set(String(formData.get('extra') || '').split(/[\s,;]+/).map((x) => x.trim().toLowerCase()).filter(Boolean))];
  const badExtra = extras.filter((x) => !isEmail(x));
  if (badExtra.length) fail(`These do not look like email addresses: ${badExtra.slice(0, 3).join(', ')}`);
  for (const x of extras) people.push({ email: x, name: '', kind: 'extra' });

  const seen = new Set();
  people = people.filter((p) => (seen.has(p.email) ? false : (seen.add(p.email), true)));
  if (people.length === 0) fail('There is nobody to send to. Choose a group or add some email addresses.');
  if (people.length > MAX_RECIPIENTS) fail(`That is ${people.length} people. Please send to at most ${MAX_RECIPIENTS} at a time.`);

  const onlyNew = formData.get('only_new') === 'on';
  const skippedWhy = {};
  const skip = (why) => { skippedWhy[why] = (skippedWhy[why] || 0) + 1; };
  let sent = 0, failed = 0;
  for (const p of people) {
    const vars = { ...baseVars, name: p.name || 'there', email: p.email, company: p.company || '', status: p.status || '' };
    if (needsPassword) {
      if (p.kind !== 'user') { skip('no account yet (not registered)'); continue; }
      if (p.team) { skip('team accounts'); continue; }
      if (onlyNew && p.last_login_at) { skip('already logged in'); continue; }
      const pw = randomPassword();
      const expires = new Date(Date.now() + TEMP_PASSWORD_HOURS * 3600 * 1000);
      await db.query(
        `update users set password_hash = $2, must_change_password = true, temp_credential_expires_at = $3::timestamptz, updated_at = now() where id = $1`,
        [p.user_id, await hashPassword(pw), expires.toISOString()]
      );
      vars.password = pw;
      vars.expires = fmt(expires);
    }
    const mailId = await sendEmail({ to: p.email, subject: render(subject, vars), body: render(body, vars), templateKey: 'bulk', eventId: e.id });
    const row = await db.one('select status from email_log where id = $1', [mailId]);
    if (row?.status === 'failed') failed++; else sent++;
  }
  const skippedN = Object.values(skippedWhy).reduce((a, b) => a + b, 0);
  await audit(db, actor.id, 'email.bulk_sent', 'event', e.id, { group, sent, failed, skipped: skippedN, logins: needsPassword });
  const why = Object.entries(skippedWhy).map(([k, v]) => `${v} ${k}`).join(', ');
  redirect(url(here, { notice: `Sent ${sent} email${sent === 1 ? '' : 's'}.${failed ? ` ${failed} failed (see Emails, recently sent).` : ''}${skippedN ? ` Skipped ${skippedN}: ${why}.` : ''}` }));
}
