import { db } from './db.js';

export function render(text, vars) {
  return String(text).replace(/\{\{\s*(\w+)\s*\}\}/g, (_, k) => (vars[k] ?? ''));
}

export const appUrl = () => (process.env.APP_URL || 'http://localhost:3000').replace(/\/$/, '');

/* ---------- Which mail service is switched on ---------- */
// RESEND_API_KEY  -> Resend (an HTTPS call, nothing to install). Needs MAIL_FROM on a domain you verified at Resend to reach anyone but yourself.
// SMTP_URL        -> any mail server (Gmail app password, Zoho, your hosting's mail...), through nodemailer.
// neither         -> emails are only saved in the Emails list (on localhost: /dev/mailbox).
const env = (k) => String(process.env[k] || '').trim();

export function mailMode() {
  if (env('RESEND_API_KEY')) return 'resend';
  if (env('SMTP_URL')) return 'smtp';
  return 'off';
}
export const mailOn = () => mailMode() !== 'off';

const RESEND_TRY_SENDER = 'Eventora <onboarding@resend.dev>';
export function mailFrom() {
  const f = env('MAIL_FROM');
  if (f) return f;
  return mailMode() === 'resend' ? RESEND_TRY_SENDER : 'Eventora <no-reply@eventora.example>';
}

// What the Emails page shows. Never includes a password or key.
export function mailInfo() {
  const mode = mailMode();
  const from = mailFrom();
  let host = '';
  if (mode === 'smtp') { try { host = new URL(env('SMTP_URL')).hostname; } catch { host = ''; } }
  const trySender = mode === 'resend' && /@resend\.dev\b/i.test(from);
  const placeholder = mode === 'smtp' && !env('MAIL_FROM');
  return {
    mode,
    on: mode !== 'off',
    service: mode === 'resend' ? 'Resend' : mode === 'smtp' ? `your mail server${host ? ` (${host})` : ''}` : '',
    from,
    replyTo: env('MAIL_REPLY_TO'),
    trySender,
    warning: trySender
      ? 'MAIL_FROM is not set, so Eventora is using Resend\'s test sender. Resend only delivers that to the email address of your own Resend account. Verify your domain at Resend and set MAIL_FROM (for example Eventora <events@yourdomain.com>) so guests receive their emails.'
      : placeholder
        ? 'MAIL_FROM is not set. Most mail servers refuse the placeholder sender, so set MAIL_FROM to an address your mail server lets you send from.'
        : '',
  };
}

/* ---------- Saving an email ---------- */
// `attachment` is an optional { filename, text, contentType } (used for calendar invites).
// `clientId` (or the `eventId` it is about) says which client the email belongs to, so each client's admins only see their own emails in the Emails list.
// When it is not given, the recipient's own client is used if they work for exactly one; otherwise the email belongs to no client (platform mail).
async function clientOfRecipient(to) {
  const rows = await db.rows(
    `select distinct cm.client_id from client_members cm join users u on u.id = cm.user_id where lower(u.email) = lower($1)`,
    [to]
  );
  return rows.length === 1 ? rows[0].client_id : null;
}

// Every email is saved to email_log first. With a mail service on, it then goes out (now, or from the queue when `defer` is true).
// Without one it stays 'logged': that is the "inbox" on localhost (see /dev/mailbox), and it is never sent later by itself.
export async function sendEmail({ to, subject, body, templateKey = null, attachment = null, clientId = null, eventId = null, defer = false }) {
  let client = clientId;
  if (!client && eventId) client = (await db.one('select client_id from events where id = $1', [eventId]))?.client_id || null;
  if (!client) client = await clientOfRecipient(to);
  const row = await db.one(
    `insert into email_log (to_email, subject, body, template_key, status, attachment_name, attachment_text, client_id, event_id) values ($1,$2,$3,$4,$5,$6,$7,$8,$9) returning id`,
    [to, subject, body, templateKey, mailOn() ? 'queued' : 'logged', attachment?.filename ?? null, attachment?.text ?? null, client, eventId || null]
  );
  if (mailOn() && !defer) {
    const claimed = await db.one(`update email_log set status='sending', claimed_at=now(), attempts=attempts+1 where id=$1 and status='queued' returning *`, [row.id]);
    if (claimed) await deliver(claimed);
  }
  return row.id;
}

export async function sendTemplate(key, to, vars, { attachment = null, clientId = null, eventId = null } = {}) {
  const t = await db.one('select subject, body from email_templates where key=$1', [key]);
  if (!t) throw new Error(`Missing email template: ${key}`);
  return sendEmail({ to, subject: render(t.subject, vars), body: render(t.body, vars), templateKey: key, attachment, clientId, eventId });
}

/* ---------- Handing one email to the mail service ---------- */
const MAX_ATTEMPTS = 5;
const MAX_QUEUE_DAYS = 7;

// quota: the service says no more today (stop and keep the rest waiting). temporary: worth trying again soon. Neither: this email will never work as it is.
class MailError extends Error {
  constructor(message, { quota = false, temporary = false } = {}) {
    super(message);
    this.quota = quota;
    this.temporary = temporary;
  }
}

const attachmentOf = (row) => (row.attachment_name
  ? { filename: row.attachment_name, text: row.attachment_text || '', contentType: /\.ics$/i.test(row.attachment_name) ? 'text/calendar; charset=utf-8; method=PUBLISH' : 'text/plain; charset=utf-8' }
  : null);

async function viaResend(row) {
  const base = (env('RESEND_API_URL') || 'https://api.resend.com').replace(/\/$/, '');
  const att = attachmentOf(row);
  const payload = { from: mailFrom(), to: [row.to_email], subject: row.subject, text: row.body };
  if (env('MAIL_REPLY_TO')) payload.reply_to = env('MAIL_REPLY_TO');
  if (att) payload.attachments = [{ filename: att.filename, content: Buffer.from(att.text, 'utf8').toString('base64'), content_type: att.contentType }];
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 25000);
  let res;
  try {
    res = await fetch(`${base}/emails`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env('RESEND_API_KEY')}`,
        'Content-Type': 'application/json',
        // The same email asked for twice (a timeout, then a retry) is only sent once. A manual retry gets a new number.
        'Idempotency-Key': `eventora-${row.id}-${row.retries || 0}`,
      },
      body: JSON.stringify(payload),
      signal: ctl.signal,
    });
  } catch (e) {
    throw new MailError(e?.name === 'AbortError' ? 'The mail service did not answer in time.' : `Could not reach the mail service: ${e?.message || e}`, { temporary: true });
  } finally {
    clearTimeout(timer);
  }
  let data = {};
  try { data = await res.json(); } catch { data = {}; }
  if (res.ok) return { id: data.id || null };
  const text = String(data.message || data.error || `The mail service answered ${res.status}.`).slice(0, 400);
  const name = String(data.name || '');
  if (res.status === 429 && /quota/i.test(name)) throw new MailError(`${text} (daily or monthly limit reached)`, { quota: true });
  if (res.status === 429 || res.status === 409 || res.status >= 500) throw new MailError(text, { temporary: true });
  if (res.status === 401 || res.status === 403) throw new MailError(`${text}${/domain|verify|testing/i.test(text) ? '' : ' Check RESEND_API_KEY and MAIL_FROM.'}`);
  throw new MailError(text);
}

const smtpCache = (globalThis.__eventoraSmtp ??= { url: null, transport: null });
async function smtpTransport() {
  const url = env('SMTP_URL');
  if (smtpCache.url !== url) {
    smtpCache.transport?.close?.();
    const nodemailer = (await import('nodemailer')).default;
    smtpCache.transport = nodemailer.createTransport(url, { pool: true, maxConnections: 2, maxMessages: 50, connectionTimeout: 15000, greetingTimeout: 15000, socketTimeout: 30000 });
    smtpCache.url = url;
  }
  return smtpCache.transport;
}

async function viaSmtp(row) {
  const att = attachmentOf(row);
  try {
    const info = await (await smtpTransport()).sendMail({
      from: mailFrom(),
      to: row.to_email,
      subject: row.subject,
      text: row.body,
      ...(env('MAIL_REPLY_TO') ? { replyTo: env('MAIL_REPLY_TO') } : {}),
      ...(att ? { attachments: [{ filename: att.filename, content: att.text, contentType: att.contentType }] } : {}),
    });
    return { id: info?.messageId || null };
  } catch (e) {
    const msg = String(e?.response || e?.message || e).slice(0, 400);
    const code = Number(e?.responseCode) || 0;
    if (/quota|rate limit|too many|limit exceeded|throttl/i.test(msg)) throw new MailError(msg, { quota: true });
    // 421, 450, 451, 452 and connection problems are the server saying "not now".
    if ([421, 450, 451, 452].includes(code) || /^(ECONNECTION|ETIMEDOUT|ESOCKET|ECONNRESET|EDNS|ECONNREFUSED)$/.test(String(e?.code || ''))) throw new MailError(msg, { temporary: true });
    throw new MailError(msg);
  }
}

// Sends one email that this copy of the app has claimed (status 'sending') and records what happened.
// Returns 'sent', 'failed', 'queued' (will be tried again) or 'quota' (the service has no room left right now).
async function deliver(row) {
  try {
    const out = mailMode() === 'resend' ? await viaResend(row) : await viaSmtp(row);
    await db.query(`update email_log set status='sent', sent_at=now(), error=null, claimed_at=null, provider=$2, provider_id=$3 where id=$1`, [row.id, mailMode(), out.id]);
    return 'sent';
  } catch (e) {
    const err = e instanceof MailError ? e : new MailError(String(e?.message || e).slice(0, 400));
    if (err.quota || (err.temporary && row.attempts < MAX_ATTEMPTS)) {
      await db.query(`update email_log set status='queued', error=$2, claimed_at=null where id=$1`, [row.id, err.message]);
      return err.quota ? 'quota' : 'queued';
    }
    const why = err.temporary ? `${err.message} (gave up after ${MAX_ATTEMPTS} tries)` : err.message;
    await db.query(`update email_log set status='failed', error=$2, claimed_at=null where id=$1`, [row.id, why.slice(0, 500)]);
    return 'failed';
  }
}

/* ---------- The queue ---------- */
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// How long one request may spend sending. Vercel's Hobby plan stops a function after 300 seconds, so stay well inside it.
export const mailBudget = () => Number(process.env.MAIL_BUDGET_MS) || 240000;
const gapMs = () => (process.env.MAIL_GAP_MS !== undefined && process.env.MAIL_GAP_MS !== '' ? Number(process.env.MAIL_GAP_MS) || 0 : mailMode() === 'resend' ? 120 : 0);

async function claimNext(eventId, skip) {
  return db.one(
    `update email_log set status='sending', claimed_at=now(), attempts=attempts+1
      where id = (select id from email_log where status = 'queued' and ($1::uuid is null or event_id = $1) and not (id = any($2::uuid[])) order by created_at, id limit 1 for update skip locked)
      returning *`,
    [eventId || null, skip]
  );
}

export async function queueCounts(eventId = null) {
  return db.one(
    `select count(*) filter (where status in ('queued','sending'))::int as waiting,
            count(*) filter (where status = 'failed' and created_at > now() - interval '7 days')::int as failed
       from email_log where ($1::uuid is null or event_id = $1)`,
    [eventId || null]
  );
}

// Sends what is waiting, oldest first, until the time budget is used up or the mail service says stop.
// eventId limits it to one event's emails. Returns { sent, failed, left, stopped } where stopped is null, 'off', 'quota' or 'service'.
export async function drainQueue({ eventId = null, deadline = null } = {}) {
  const out = { sent: 0, failed: 0, left: 0, stopped: null };
  if (!mailOn()) return { ...out, stopped: 'off' };
  const end = deadline ?? Date.now() + mailBudget();
  // An email claimed by a copy of the app that then stopped is picked up again after ten minutes.
  await db.query(`update email_log set status='queued', claimed_at=null where status='sending' and claimed_at < now() - interval '10 minutes'`);
  // A reminder that goes out a week late does more harm than good.
  await db.query(`update email_log set status='failed', error=$1 where status='queued' and created_at < now() - interval '${MAX_QUEUE_DAYS} days'`, [`Not sent: it waited more than ${MAX_QUEUE_DAYS} days in the queue.`]);
  const tried = [];
  let trouble = 0;
  while (Date.now() < end) {
    const row = await claimNext(eventId, tried);
    if (!row) break;
    tried.push(row.id);
    const r = await deliver(row);
    if (r === 'sent') { out.sent++; trouble = 0; }
    else if (r === 'failed') { out.failed++; trouble = 0; }
    else if (r === 'quota') { out.stopped = 'quota'; break; }
    else if (++trouble >= 3) { out.stopped = 'service'; break; }
    const gap = gapMs();
    if (gap) await sleep(gap);
  }
  out.left = (await queueCounts(eventId)).waiting;
  return out;
}

// Puts this event's (or, with no event, every) recently failed email back in the queue. Returns how many.
export async function requeueFailed({ eventId = null } = {}) {
  const rows = await db.rows(
    `update email_log set status='queued', error=null, attempts=0, retries=retries+1, claimed_at=null
      where status = 'failed' and created_at > now() - interval '7 days' and ($1::uuid is null or event_id = $1) returning id`,
    [eventId || null]
  );
  return rows.length;
}

// One sentence about what a drain did, for the page notice.
export function drainText(r) {
  const bits = [];
  if (r.sent) bits.push(`${r.sent} sent`);
  if (r.failed) bits.push(`${r.failed} failed`);
  if (!bits.length) bits.push('nothing was sent');
  let s = bits.join(', ');
  if (r.left) {
    s += `. ${r.left} still waiting`;
    s += r.stopped === 'quota' ? ' because the mail service has reached its sending limit for now. They go out by themselves later (or press Send waiting emails)'
      : r.stopped === 'service' ? ' because the mail service is not answering. Try again in a few minutes'
        : ' (there was no time left in this request). Press Send waiting emails to continue';
  }
  return `${s}.`;
}
