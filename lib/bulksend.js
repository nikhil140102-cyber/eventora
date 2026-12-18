// The shared part of "send this message to a group": who gets it, each person's fill-in fields, and putting each email in the queue.
// Used by the Email tab (send now) and by scheduled sends (the daily job). Not a 'use server' file: nothing here is callable from the browser.
import { db } from '@/lib/db.js';
import { fmt, isEmail, joinLink, whereText } from '@/lib/format.js';
import { hashPassword, randomPassword, TEMP_PASSWORD_HOURS } from '@/lib/passwords.js';
import { appUrl, drainQueue, getMail, mailBudget, render, sendEmail } from '@/lib/mail.js';
import { audit } from '@/lib/audit.js';
import { loadPlanData, planFieldsIn, planFor, planIsEmpty } from '@/lib/guestplan.js';

export const MAX_RECIPIENTS = 500;

export const GROUP_SQL = {
  all: `r.status not in ('cancelled','rejected')`,
  confirmed: `r.status = 'confirmed'`,
  pending: `r.status = 'pending'`,
  waitlisted: `r.status = 'waitlisted'`,
  not_checked_in: `r.status in ('confirmed','pending') and r.checked_in_at is null`,
  checked_in: `r.status = 'attended'`,
  rejected: `r.status = 'rejected'`,
  no_documents: `r.status in ('confirmed','attended') and not exists (select 1 from guest_documents d where d.registration_id = r.id)`,
};
export const GROUP_LABEL = {
  all: 'everyone registered', confirmed: 'confirmed guests', pending: 'pending guests', waitlisted: 'waitlisted guests', not_checked_in: 'guests not checked in',
  checked_in: 'guests who attended', rejected: 'rejected guests', no_documents: 'guests with no ID document', guests: 'the guest list and hosts', none: 'extra addresses',
  everyone: 'everyone: registered people, guests and hosts', hosts: 'the hosts',
};
// The audiences the Email tab offers, besides the registration ones in GROUP_SQL.
export const GUEST_GROUPS = ['everyone', 'guests', 'hosts'];

// A date column comes back as a Date or as text depending on the database; either way, YYYY-MM-DD.
export const ymdOf = (v) => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v ?? '').slice(0, 10));

export const hasPassword = (text) => /\{\{\s*password\s*\}\}/.test(text);

export function baseVars(e) {
  return {
    event: e.title,
    date: e.starts_at ? fmt(e.starts_at, e.timezone) : 'To be announced',
    venue: whereText(e, 'To be announced'),
    join_link: joinLink(e),
    login_url: `${appUrl()}/login`,
    register_url: `${appUrl()}/e/${e.slug}`,
    review_url: e.google_review_url || '',
    forgot_url: `${appUrl()}/forgot-password`,
  };
}

// People who are registered for the event (and have an account), for one registration group.
async function registeredPeople(e, cond) {
  return (await db.rows(
    `select u.id as user_id, u.email, u.full_name, u.company, u.last_login_at, r.status,
            exists (select 1 from memberships m join roles ro on ro.id = m.role_id where m.user_id = u.id and ro.key <> 'attendee') as team
       from registrations r join users u on u.id = r.user_id
      where r.event_id = $1 and u.status = 'active' and ${cond} order by u.full_name`,
    [e.id]
  )).map((u) => ({ ...u, email: u.email.toLowerCase(), name: u.full_name, kind: 'user' }));
}

// Everyone on the event's Guests tab who has an email (guests and hosts, added by hand or registered). side: 'host' for the hosts only.
// Someone whose email matches an account is treated as that account, so a message with {{password}} can reach them too.
async function guestListPeople(e, side = '') {
  return (await db.rows(
    `select g.full_name, g.email, g.company, g.status, u.id as user_id, u.last_login_at,
            exists (select 1 from memberships m join roles ro on ro.id = m.role_id where m.user_id = u.id and ro.key <> 'attendee') as team
       from guests g left join users u on lower(u.email) = lower(btrim(g.email)) and u.status = 'active'
      where g.event_id = $1 and btrim(g.email) <> '' ${side ? 'and g.side = $2' : ''} order by g.full_name`,
    side ? [e.id, side] : [e.id]
  )).map((g) => ({ ...g, email: g.email.trim().toLowerCase(), name: g.full_name, kind: g.user_id ? 'user' : 'guest' }));
}

// Who a message goes to: { people } or { error }.
export async function resolveRecipients(e, group, extraText) {
  let people = [];
  if (group === 'everyone') {
    // Registered people first, so a person who is both registered and on the guest list is the registered one (they have a status).
    people = [...(await registeredPeople(e, GROUP_SQL.all)), ...(await guestListPeople(e))];
  } else if (group === 'guests') {
    people = await guestListPeople(e);
  } else if (group === 'hosts') {
    people = await guestListPeople(e, 'host');
  } else if (GROUP_SQL[group]) {
    people = await registeredPeople(e, GROUP_SQL[group]);
  } else if (group !== 'none') return { error: 'Please choose who to send to.' };
  const extras = [...new Set(String(extraText || '').split(/[\s,;]+/).map((x) => x.trim().toLowerCase()).filter(Boolean))];
  const badExtra = extras.filter((x) => !isEmail(x));
  if (badExtra.length) return { error: `These do not look like email addresses: ${badExtra.slice(0, 3).join(', ')}` };
  for (const x of extras) people.push({ email: x, name: '', kind: 'extra' });
  const seen = new Set();
  people = people.filter((p) => (seen.has(p.email) ? false : (seen.add(p.email), true)));
  if (people.length === 0) return { error: 'There is nobody to send to. Choose a group or add some email addresses.' };
  if (people.length > MAX_RECIPIENTS) return { error: `That is ${people.length} people. Please send to at most ${MAX_RECIPIENTS} at a time.` };
  return { people };
}

// Puts one email per person in the queue (nothing is sent here). A person with nothing to say (their plan is empty for the fields used) is skipped.
// allowPassword: only the Email tab, for someone who may send logins. A scheduled message never carries a password.
// Returns { error } or { people, queued, skipped: {reason: n}, skippedN, notStarted, logins }.
export async function queueBulk({ event: e, subject, body, group, extra, onlyNew, files = null, allowPassword = false, startedAt = Date.now() }) {
  const needsPassword = hasPassword(subject + body);
  if (needsPassword && !allowPassword) return { error: 'A message with {{password}} can only be sent now, not scheduled.' };
  const found = await resolveRecipients(e, group, extra);
  if (found.error) return found;
  const base = baseVars(e);
  const used = planFieldsIn(subject + body);
  const planData = used.length ? await loadPlanData(e) : null;
  const now = new Date();
  const skipped = {};
  const skip = (why) => { skipped[why] = (skipped[why] || 0) + 1; };
  // Setting passwords is the slow part (each one is hashed). Leave time for sending, and say how many were not reached.
  const stopAt = startedAt + mailBudget() * 0.55;
  let queued = 0;
  let notStarted = 0;
  for (const p of found.people) {
    if (needsPassword && Date.now() > stopAt) { notStarted++; continue; }
    const vars = { ...base, name: p.name || 'there', email: p.email, company: p.company || '', status: p.status || '' };
    if (planData) {
      const plan = planFor(planData, { email: p.email, userId: p.user_id }, now);
      if (planIsEmpty(plan, used)) { skip('nothing in their plan to show'); continue; }
      Object.assign(vars, plan);
    }
    if (needsPassword) {
      if (p.kind !== 'user') { skip('no account yet (a password can only go to registered people or people who have an account)'); continue; }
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
    await sendEmail({ to: p.email, subject: render(subject, vars), body: render(body, vars), templateKey: 'bulk', eventId: e.id, files, defer: true });
    queued++;
  }
  const skippedN = Object.values(skipped).reduce((a, b) => a + b, 0);
  return { people: found.people.length, queued, skipped, skippedN, notStarted, logins: needsPassword };
}

export const skippedText = (skipped) => Object.entries(skipped).map(([k, v]) => `${v} ${k}`).join(', ');

/* ---------- Scheduled sends ---------- */

// Today's date in the event's own time zone, as YYYY-MM-DD.
export const todayIn = (tz, now = new Date()) => new Date(now).toLocaleDateString('en-CA', { timeZone: tz || 'Asia/Kolkata' });
export const dayShift = (ymd, n) => new Date(Date.parse(`${ymd}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
export const isYmd = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s)) && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;

// "7 days before", "event day" or a date typed in: the day a message should go out, or an error to show.
export function scheduleDay(e, choice, typed) {
  const tz = e.timezone || 'Asia/Kolkata';
  let day = '';
  if (choice === 'date') {
    if (!isYmd(typed)) return { error: 'Please pick the day to send it on.' };
    day = typed;
  } else if (/^d\d{1,2}$/.test(choice)) {
    if (!e.starts_at) return { error: 'This event has no start date yet, so there is no day to count back from.' };
    day = dayShift(todayIn(tz, e.starts_at), -Number(choice.slice(1)));
  } else return { error: 'Please choose when to send it.' };
  if (day <= todayIn(tz)) return { error: `That day (${day}) is today or has passed. Choose a later day, or use Send now.` };
  return { day };
}

// Runs every scheduled message whose day has come (the day is read in each event's own time zone), then sends what is waiting.
// Called by the daily job (/api/cron/mail). Nothing runs while no mail service is set up, so a message is never used up without being sent.
// Returns { ran, results: [{ id, status, result }], drain }.
export async function runDueJobs({ startedAt = Date.now() } = {}) {
  const out = { ran: 0, results: [], drain: null };
  if (!(await getMail()).on) return { ...out, off: true };
  // MAIL_TEST_TODAY (YYYY-MM-DD) is only for the automated tests: it pretends today is that day, so a message can be made due without waiting.
  const pretend = isYmd(process.env.MAIL_TEST_TODAY) ? process.env.MAIL_TEST_TODAY : null;
  const due = await db.rows(
    `select j.id from email_jobs j join events e on e.id = j.event_id
      where e.deleted_at is null and j.status = 'scheduled' and j.send_on <= coalesce($1::date, (now() at time zone coalesce(nullif(e.timezone, ''), 'Asia/Kolkata'))::date)
      order by j.send_on, j.created_at`,
    [pretend]
  );
  for (const d of due) {
    // Only one copy of the app may run a given message.
    const job = await db.one(`update email_jobs set status = 'running', ran_at = now() where id = $1 and status = 'scheduled' returning *`, [d.id]);
    if (!job) continue;
    let status = 'done';
    let result = '';
    try {
      const e = await db.one('select * from events where id = $1', [job.event_id]);
      const r = await queueBulk({ event: e, subject: job.subject, body: job.body, group: job.grp, extra: job.extra, onlyNew: job.only_new, files: job.files, allowPassword: false, startedAt });
      if (r.error) throw new Error(r.error);
      result = `${r.queued} email${r.queued === 1 ? '' : 's'} queued${r.skippedN ? `, ${r.skippedN} skipped (${skippedText(r.skipped)})` : ''}.`;
      await audit(db, job.created_by, 'email.job_ran', 'event', job.event_id, { group: job.grp, queued: r.queued, skipped: r.skippedN, scheduled_for: ymdOf(job.send_on) });
    } catch (err) {
      status = 'failed';
      result = String(err.message || err).slice(0, 300);
    }
    await db.query(`update email_jobs set status = $2, result = $3 where id = $1`, [job.id, status, result]);
    out.ran++;
    out.results.push({ id: job.id, status, result });
  }
  out.drain = await drainQueue({ deadline: startedAt + mailBudget() });
  return out;
}
