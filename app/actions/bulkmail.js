'use server';

import { redirect } from 'next/navigation';
import { db } from '@/lib/db.js';
import { guard, guardPlatform, str, url } from '@/lib/guard.js';
import { fmt, isUuid } from '@/lib/format.js';
import { can } from '@/lib/permissions.js';
import { audit } from '@/lib/audit.js';
import { TEMP_PASSWORD_HOURS } from '@/lib/passwords.js';
import { drainQueue, drainText, getMail, mailBudget, render, requeueFailed, sendEmail } from '@/lib/mail.js';
import { baseVars, GROUP_LABEL, hasPassword, queueBulk, resolveRecipients, scheduleDay, skippedText, ymdOf } from '@/lib/bulksend.js';
import { loadPlanData, planFieldsIn, planFor, SAMPLE_PLAN } from '@/lib/guestplan.js';
import { checkAttachments } from '@/lib/attachments.js';

// Every export here is callable from the browser, so each one checks its own permission.

async function eventOf(formData) {
  const id = str(formData, 'event_id');
  const e = isUuid(id) ? await db.one('select * from events where id = $1', [id]) : null;
  if (!e) redirect('/forbidden');
  return e;
}

export async function sendBulkEmail(formData) {
  const e = await eventOf(formData);
  const actor = await guard('email.send', e.id);
  const here = `/admin/events/${e.slug}/email`;
  const keep = { template: str(formData, 'template') };
  const fail = (msg) => redirect(url(here, { ...keep, error: msg }));

  const subject = str(formData, 'subject');
  const body = String(formData.get('body') ?? '').trim();
  if (!subject || !body) fail('Please write a subject and a message.');
  const group = str(formData, 'group');
  const mode = ['test', 'schedule'].includes(str(formData, 'mode')) ? str(formData, 'mode') : 'send';
  const needsPassword = hasPassword(subject + body);
  if (needsPassword && !(await can(actor.id, 'registration.resend_login', e.id))) fail('You do not have permission to send logins.');
  // Files attached with the "Attach files" box (they were uploaded already; the form only carries their ids).
  const attached = await checkAttachments(e.id, formData.getAll('attachment_id'));
  if (attached.error) fail(attached.error);
  const files = attached.files.map((f) => f.id);
  const fileBit = files.length ? ` with ${files.length} attached file${files.length === 1 ? '' : 's'}` : '';

  if (mode === 'test') {
    const vars = { ...baseVars(e), name: actor.full_name || 'there', email: actor.email, company: 'Sample Co', status: 'confirmed', password: 'Sample1234', expires: fmt(new Date(Date.now() + TEMP_PASSWORD_HOURS * 3600 * 1000)) };
    const used = planFieldsIn(subject + body);
    let sampled = false;
    if (used.length) {
      const own = planFor(await loadPlanData(e), { email: actor.email, userId: actor.id });
      for (const f of used) {
        if (own[f]) vars[f] = own[f];
        else { vars[f] = SAMPLE_PLAN[f]; sampled = true; }
      }
    }
    const id = await sendEmail({ to: actor.email, subject: `[TEST] ${render(subject, vars)}`, body: render(body, vars), templateKey: 'bulk_test', eventId: e.id, files });
    const row = await db.one('select status, error from email_log where id = $1', [id]);
    const sampleBit = sampled ? ' You have no plan of your own on this event for some fields, so the test shows a sample plan.' : '';
    if (!(await getMail()).on) redirect(url(here, { ...keep, notice: `Test saved for ${actor.email}${fileBit}. Nothing was sent because no mail service is set up yet (see Admin > Emails). On localhost, open /dev/mailbox to read it.${sampleBit}` }));
    if (row?.status === 'sent') redirect(url(here, { ...keep, notice: `Test sent to ${actor.email}${fileBit}. Your own password was not changed. Check that inbox (and spam).${sampleBit}` }));
    if (row?.status === 'failed') redirect(url(here, { ...keep, error: `The test email failed: ${row.error || 'unknown error'}` }));
    redirect(url(here, { ...keep, notice: 'The test is waiting in the queue. Press Send waiting emails to send it now.' }));
  }

  const onlyNew = formData.get('only_new') === 'on';
  const extra = String(formData.get('extra') || '');

  if (mode === 'schedule') {
    if (needsPassword) fail('A message with {{password}} has to go out now. A password is only created when the email is sent, and it stops working after 48 hours.');
    const when = scheduleDay(e, str(formData, 'sched'), str(formData, 'send_on'));
    if (when.error) fail(when.error);
    const check = await resolveRecipients(e, group, extra); // so a mistake shows now, not on the day
    if (check.error) fail(check.error);
    await db.query(
      `insert into email_jobs (event_id, created_by, subject, body, grp, extra, only_new, send_on, files) values ($1,$2,$3,$4,$5,$6,$7,$8::date,$9::uuid[])`,
      [e.id, actor.id, subject, body, group, extra, onlyNew, when.day, files.length ? files : null]
    );
    await audit(db, actor.id, 'email.scheduled', 'event', e.id, { group, send_on: when.day });
    redirect(url(here, { notice: `Scheduled for ${when.day}${fileBit}. On that day it goes to ${GROUP_LABEL[group] || 'the people you chose'}, each with their own details and itinerary as they are then. You can cancel it in the list below until then.${(await getMail()).on ? '' : ' No mail service is set up yet, so it waits until one is.'}` }));
  }

  // Send now: put one email per person in the queue, then send as many as the time allows.
  const startedAt = Date.now();
  const res = await queueBulk({ event: e, subject, body, group, extra, onlyNew, files, allowPassword: true, startedAt });
  if (res.error) fail(res.error);
  const skippedBit = res.skippedN ? ` Skipped ${res.skippedN}: ${skippedText(res.skipped)}.` : '';
  const notStartedBit = res.notStarted ? ` ${res.notStarted} ${res.notStarted === 1 ? 'person was' : 'people were'} not reached in time and nothing was changed for them. Send again with the skip option ticked.` : '';
  if (!(await getMail()).on) {
    await audit(db, actor.id, 'email.bulk_sent', 'event', e.id, { group, sent: 0, saved: res.queued, skipped: res.skippedN, logins: res.logins });
    redirect(url(here, { notice: `Saved ${res.queued} email${res.queued === 1 ? '' : 's'}${fileBit}. Nothing was sent because no mail service is set up yet (see Admin > Emails).${skippedBit}${notStartedBit}` }));
  }
  const drain = await drainQueue({ eventId: e.id, deadline: startedAt + mailBudget() });
  await audit(db, actor.id, 'email.bulk_sent', 'event', e.id, { group, queued: res.queued, sent: drain.sent, failed: drain.failed, waiting: drain.left, skipped: res.skippedN, logins: res.logins });
  const failedBit = drain.failed ? ` ${drain.failed} failed (see Waiting and failed below).` : '';
  const leftBit = drain.left ? ` ${drain.left} still waiting${drain.stopped === 'quota' ? ': the mail service has reached its sending limit for now, so they go out by themselves later' : drain.stopped === 'service' ? ': the mail service is not answering, try again in a few minutes' : ': there was no time left in this request, press Send waiting emails to continue'}.` : '';
  redirect(url(here, { notice: `Sent ${drain.sent} email${drain.sent === 1 ? '' : 's'}${fileBit}.${failedBit}${leftBit}${skippedBit}${notStartedBit}` }));
}

// Sends this event's emails that are still waiting (the time ran out, or the mail service was busy).
export async function sendWaitingEmails(formData) {
  const e = await eventOf(formData);
  const actor = await guard('email.send', e.id);
  const here = `/admin/events/${e.slug}/email`;
  if (!(await getMail()).on) redirect(url(here, { error: 'No mail service is set up yet, so there is nothing to send with. See Admin > Emails.' }));
  const r = await drainQueue({ eventId: e.id });
  await audit(db, actor.id, 'email.queue_sent', 'event', e.id, { sent: r.sent, failed: r.failed, waiting: r.left });
  redirect(url(here, { notice: drainText(r) }));
}

// Puts this event's failed emails (from the last 7 days) back in the queue and sends them.
export async function retryFailedEmails(formData) {
  const e = await eventOf(formData);
  const actor = await guard('email.send', e.id);
  const here = `/admin/events/${e.slug}/email`;
  if (!(await getMail()).on) redirect(url(here, { error: 'No mail service is set up yet, so there is nothing to send with. See Admin > Emails.' }));
  const n = await requeueFailed({ eventId: e.id });
  if (!n) redirect(url(here, { notice: 'There are no failed emails from the last 7 days to try again.' }));
  const r = await drainQueue({ eventId: e.id });
  await audit(db, actor.id, 'email.retried', 'event', e.id, { retried: n, sent: r.sent, failed: r.failed });
  redirect(url(here, { notice: `Tried ${n} failed email${n === 1 ? '' : 's'} again: ${drainText(r)}` }));
}

export async function cancelScheduledEmail(formData) {
  const id = str(formData, 'job_id');
  const job = isUuid(id) ? await db.one('select j.*, e.slug from email_jobs j join events e on e.id = j.event_id where j.id = $1', [id]) : null;
  if (!job) redirect('/forbidden');
  const actor = await guard('email.send', job.event_id);
  const here = `/admin/events/${job.slug}/email`;
  const done = await db.one(`update email_jobs set status = 'cancelled' where id = $1 and status = 'scheduled' returning id`, [id]);
  if (!done) redirect(url(here, { error: 'That message has already gone out or was cancelled.' }));
  await audit(db, actor.id, 'email.schedule_cancelled', 'event', job.event_id, { group: job.grp, send_on: ymdOf(job.send_on) });
  redirect(url(here, { notice: 'The scheduled message was cancelled. Nothing will be sent.' }));
}

/* ---------- Across every event (Emails page, Super Admin only) ---------- */

export async function sendAllWaitingEmails() {
  const user = await guardPlatform();
  if (!(await getMail()).on) redirect(url('/admin/emails', { error: 'No mail service is set up yet, so there is nothing to send with.' }));
  const r = await drainQueue({});
  await audit(db, user.id, 'email.queue_sent', 'platform', '', { sent: r.sent, failed: r.failed, waiting: r.left });
  redirect(url('/admin/emails', { notice: drainText(r) }));
}

export async function retryAllFailedEmails() {
  const user = await guardPlatform();
  if (!(await getMail()).on) redirect(url('/admin/emails', { error: 'No mail service is set up yet, so there is nothing to send with.' }));
  const n = await requeueFailed({});
  if (!n) redirect(url('/admin/emails', { notice: 'There are no failed emails from the last 7 days to try again.' }));
  const r = await drainQueue({});
  await audit(db, user.id, 'email.retried', 'platform', '', { retried: n, sent: r.sent, failed: r.failed });
  redirect(url('/admin/emails', { notice: `Tried ${n} failed email${n === 1 ? '' : 's'} again: ${drainText(r)}` }));
}
