import { db } from './db.js';
import { loadAttachments } from './attachments.js';
import { openText } from './secretbox.js';

export function render(text, vars) {
  return String(text).replace(/\{\{\s*(\w+)\s*\}\}/g, (_, k) => (vars[k] ?? ''));
}

export const appUrl = () => (process.env.APP_URL || 'http://localhost:3000').replace(/\/$/, '');

/* ---------- Which mail service is switched on ---------- */
// Two places can say it, and the app's own settings win:
//   1. Admin > Platform > Email (a Super Admin types the details in; the password or key is stored encrypted).
//   2. The server's environment variables: RESEND_API_KEY (Resend over HTTPS) or SMTP_URL (any mail server), with MAIL_FROM and MAIL_REPLY_TO.
// With neither, emails are only saved in the Emails list (on localhost: /dev/mailbox).
const env = (k) => String(process.env[k] || '').trim();

// The choices on the Platform page. perMinute is a limit the service puts on how fast one mailbox may send (Microsoft 365 allows 30 a minute).
export const MAIL_PRESETS = {
  outlook: { label: 'Outlook / Microsoft 365', host: 'smtp.office365.com', port: 587, security: 'starttls', perMinute: 25, secretLabel: 'Password' },
  gmail: { label: 'Gmail / Google Workspace', host: 'smtp.gmail.com', port: 465, security: 'ssl', perMinute: 0, secretLabel: 'App password' },
  resend: { label: 'Resend', secretLabel: 'API key' },
  smtp: { label: 'Other mail server (SMTP)', secretLabel: 'Password' },
};
export const MAIL_KEYS = ['mail_service', 'mail_from_name', 'mail_from_email', 'mail_reply_to', 'mail_username', 'mail_host', 'mail_port', 'mail_security', 'mail_per_minute', 'mail_secret'];

const RESEND_TRY_SENDER = 'Eventora <onboarding@resend.dev>';
// What must never be shown on a page is kept out of the settings object itself. Like the cache below it lives on globalThis, because Next compiles pages, actions and
// route handlers as separate copies of this file and they all share the one cached settings object.
const secrets = (globalThis.__eventoraMailSecrets ??= new WeakMap());
const secretsOf = (cfg) => secrets.get(cfg) || {};
const cache = (globalThis.__eventoraMailCfg ??= { at: 0, cfg: null });
export const forgetMailConfig = () => { cache.at = 0; cache.cfg = null; };

const cleanLine = (v) => String(v ?? '').replace(/[\r\n]+/g, ' ').trim();
export const fromAddress = (name, email) => (email ? `${cleanLine(name).replace(/[<>"]/g, '') || 'Eventora'} <${cleanLine(email)}>` : '');

function fromEnv() {
  const resendKey = env('RESEND_API_KEY');
  const smtpUrl = env('SMTP_URL');
  const mode = resendKey ? 'resend' : smtpUrl ? 'smtp' : 'off';
  let host = '';
  if (mode === 'smtp') { try { host = new URL(smtpUrl).hostname; } catch { host = ''; } }
  const from = env('MAIL_FROM') || (mode === 'resend' ? RESEND_TRY_SENDER : 'Eventora <no-reply@eventora.example>');
  const gap = env('MAIL_GAP_MS') !== '' ? Number(env('MAIL_GAP_MS')) || 0 : mode === 'resend' ? 120 : 0;
  const cfg = {
    mode, on: mode !== 'off', source: mode === 'off' ? 'none' : 'server', preset: mode === 'off' ? '' : mode,
    service: mode === 'resend' ? 'Resend' : mode === 'smtp' ? `your mail server${host ? ` (${host})` : ''}` : '',
    from, replyTo: env('MAIL_REPLY_TO'), host, user: '', gapMs: gap, problem: '',
  };
  secrets.set(cfg, { resendKey, smtp: smtpUrl });
  return cfg;
}

function fromApp(s) {
  const preset = MAIL_PRESETS[s.mail_service];
  const secret = s.mail_secret ? openText(s.mail_secret) : null;
  const fromEmail = cleanLine(s.mail_from_email);
  const from = fromAddress(s.mail_from_name, fromEmail);
  const perMinute = Number(s.mail_per_minute) > 0 ? Number(s.mail_per_minute) : preset.perMinute || 0;
  const cfg = { mode: 'off', on: false, source: 'app', preset: s.mail_service, service: preset.label, from, replyTo: cleanLine(s.mail_reply_to), host: '', user: '', gapMs: 0, problem: '' };
  const sec = {};
  if (s.mail_service === 'resend') {
    cfg.gapMs = 120;
    if (!secret) cfg.problem = s.mail_secret ? 'The saved Resend API key cannot be read any more (the server\'s secret key changed). Enter it again under Platform > Email.' : 'The Resend API key is missing. Enter it under Platform > Email.';
    else if (!from) cfg.problem = 'The From address is missing. Enter it under Platform > Email.';
    else { cfg.mode = 'resend'; cfg.on = true; sec.resendKey = secret; }
    cfg.from = from || RESEND_TRY_SENDER;
  } else {
    const host = preset.host || cleanLine(s.mail_host);
    const port = preset.port || Number(s.mail_port) || 587;
    const security = preset.security || (['ssl', 'starttls', 'plain'].includes(s.mail_security) ? s.mail_security : 'starttls');
    const user = cleanLine(s.mail_username) || (s.mail_service === 'smtp' ? '' : fromEmail);
    cfg.host = host; cfg.user = user; cfg.gapMs = perMinute ? Math.ceil(60000 / perMinute) : 0;
    if (!host) cfg.problem = 'The mail server address is missing. Enter it under Platform > Email.';
    else if (!from) cfg.problem = 'The From address is missing. Enter it under Platform > Email.';
    else if (user && !secret) cfg.problem = s.mail_secret ? 'The saved password cannot be read any more (the server\'s secret key changed). Enter it again under Platform > Email.' : 'The password is missing. Enter it under Platform > Email.';
    else {
      cfg.mode = 'smtp'; cfg.on = true; cfg.service = `${preset.label} (${host})`;
      // MAIL_TEST_HOST ("host:port") is only for the automated tests: it sends the Outlook and Gmail choices to a pretend mail server, without encryption.
      const [th, tp] = preset.host ? env('MAIL_TEST_HOST').split(':') : [''];
      const at = th ? { host: th, port: Number(tp) || 2525, secure: false, requireTLS: false } : { host, port, secure: security === 'ssl', requireTLS: security === 'starttls' };
      sec.smtp = { ...at, ...(user ? { auth: { user, pass: secret } } : {}) };
    }
  }
  secrets.set(cfg, sec);
  return cfg;
}

// What the pages and the sender need to know about the mail service. Never includes the password or key.
// `trySender` and `warning` say when what is set up will not reach guests yet.
export async function getMail() {
  if (cache.cfg && Date.now() - cache.at < 3000) return cache.cfg;
  const rows = await db.rows('select key, value from platform_settings where key = any($1)', [MAIL_KEYS]);
  const s = Object.fromEntries(rows.map((r) => [r.key, r.value]));
  let cfg;
  if (s.mail_service === 'off') {
    cfg = { mode: 'off', on: false, source: 'app', preset: 'off', service: '', from: '', replyTo: '', host: '', user: '', gapMs: 0, problem: '' };
    secrets.set(cfg, {});
  } else if (MAIL_PRESETS[s.mail_service]) cfg = fromApp(s);
  else cfg = fromEnv();
  cfg.trySender = cfg.mode === 'resend' && /@resend\.dev\b/i.test(cfg.from);
  const placeholder = cfg.mode === 'smtp' && /@eventora\.example\b/i.test(cfg.from);
  cfg.warning = cfg.problem
    || (cfg.trySender
      ? 'The From address is Resend\'s test sender, and Resend only delivers that to the email address of your own Resend account. Verify your domain at Resend and use an address on it as the From address so guests receive their emails.'
      : placeholder ? 'The From address is not set. Most mail servers refuse the placeholder sender, so set it to an address your mail server lets you send from.' : '');
  cache.cfg = cfg; cache.at = Date.now();
  return cfg;
}
// The Super Admin's saved settings for the form (the password itself is never included, only whether one is saved).
export async function getMailForm() {
  const rows = await db.rows('select key, value from platform_settings where key = any($1)', [MAIL_KEYS]);
  const s = Object.fromEntries(rows.map((r) => [r.key, r.value]));
  return { ...s, mail_secret: undefined, secretSaved: Boolean(s.mail_secret), secretReadable: s.mail_secret ? openText(s.mail_secret) !== null : false };
}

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
export async function sendEmail({ to, subject, body, templateKey = null, attachment = null, files = null, clientId = null, eventId = null, defer = false }) {
  let client = clientId;
  if (!client && eventId) client = (await db.one('select client_id from events where id = $1', [eventId]))?.client_id || null;
  if (!client) client = await clientOfRecipient(to);
  const mail = await getMail();
  const row = await db.one(
    `insert into email_log (to_email, subject, body, template_key, status, attachment_name, attachment_text, client_id, event_id, files) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::uuid[]) returning id`,
    [to, subject, body, templateKey, mail.on ? 'queued' : 'logged', attachment?.filename ?? null, attachment?.text ?? null, client, eventId || null, files && files.length ? files : null]
  );
  if (mail.on && !defer) {
    const claimed = await db.one(`update email_log set status='sending', claimed_at=now(), attempts=attempts+1 where id=$1 and status='queued' returning *`, [row.id]);
    if (claimed) await deliver(claimed, mail);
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

// Files attached on the Email tab (row.files holds their ids). A file that is gone can never be sent, so that email fails for good.
async function filesOf(row) {
  if (!row.files || !row.files.length) return [];
  try { return await loadAttachments(row.files); } catch (e) { throw new MailError(e.message); }
}

async function viaResend(row, cfg) {
  const base = (env('RESEND_API_URL') || 'https://api.resend.com').replace(/\/$/, '');
  const att = attachmentOf(row);
  const payload = { from: cfg.from, to: [row.to_email], subject: row.subject, text: row.body };
  if (cfg.replyTo) payload.reply_to = cfg.replyTo;
  const files = await filesOf(row);
  const list = [
    ...(att ? [{ filename: att.filename, content: Buffer.from(att.text, 'utf8').toString('base64'), content_type: att.contentType }] : []),
    ...files.map((f) => ({ filename: f.filename, content: f.buf.toString('base64'), content_type: f.contentType })),
  ];
  if (list.length) payload.attachments = list;
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 25000);
  let res;
  try {
    res = await fetch(`${base}/emails`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${secretsOf(cfg).resendKey}`,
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
  if (res.status === 401 || res.status === 403) throw new MailError(`${text}${/domain|verify|testing/i.test(text) ? '' : cfg.source === 'app' ? ' Check the API key and the From address under Platform > Email.' : ' Check RESEND_API_KEY and MAIL_FROM.'}`);
  throw new MailError(text);
}

const smtpCache = (globalThis.__eventoraSmtp ??= { id: null, transport: null });
async function smtpTransport(cfg) {
  const conn = secretsOf(cfg).smtp;
  const id = typeof conn === 'string' ? conn : JSON.stringify(conn);
  if (smtpCache.id !== id) {
    smtpCache.transport?.close?.();
    const nodemailer = (await import('nodemailer')).default;
    const opts = { pool: true, maxConnections: 2, maxMessages: 50, connectionTimeout: 15000, greetingTimeout: 15000, socketTimeout: 30000 };
    smtpCache.transport = typeof conn === 'string' ? nodemailer.createTransport(conn, opts) : nodemailer.createTransport({ ...conn, ...opts });
    smtpCache.id = id;
  }
  return smtpCache.transport;
}

// A login failure from the big mail services is almost always one of a few settings; say which.
function smtpHelp(cfg, code, msg) {
  if (cfg.preset === 'outlook' && (code === 535 || code === 530 || /5\.7\.(3|30|139)\b|basic auth|SmtpClientAuthentication|Authentication unsuccessful/i.test(msg))) {
    return `${msg} In Microsoft 365 an admin must switch on "Authenticated SMTP" for this mailbox (Microsoft 365 admin center > Users > the mailbox > Mail > Manage email apps), and the password must be the mailbox password or an app password if two-step verification is on. Microsoft may refuse it altogether on some accounts; Resend is the alternative.`;
  }
  if (cfg.preset === 'gmail' && (code === 535 || /5\.7\.(8|9)\b|Username and Password not accepted|Application-specific password/i.test(msg))) {
    return `${msg} Gmail needs an app password (Google account > Security > 2-Step Verification > App passwords), not the normal password. On Google Workspace the admin must allow app passwords.`;
  }
  return msg;
}

async function viaSmtp(row, cfg) {
  const att = attachmentOf(row);
  const files = await filesOf(row);
  const list = [
    ...(att ? [{ filename: att.filename, content: att.text, contentType: att.contentType }] : []),
    ...files.map((f) => ({ filename: f.filename, content: f.buf, contentType: f.contentType })),
  ];
  try {
    const info = await (await smtpTransport(cfg)).sendMail({
      from: cfg.from,
      to: row.to_email,
      subject: row.subject,
      text: row.body,
      ...(cfg.replyTo ? { replyTo: cfg.replyTo } : {}),
      ...(list.length ? { attachments: list } : {}),
    });
    return { id: info?.messageId || null };
  } catch (e) {
    const msg = String(e?.response || e?.message || e).slice(0, 400);
    const code = Number(e?.responseCode) || 0;
    if (/quota|rate limit|too many|limit exceeded|throttl/i.test(msg)) throw new MailError(msg, { quota: true });
    // 421, 450, 451, 452 and connection problems are the server saying "not now".
    if ([421, 450, 451, 452].includes(code) || /^(ECONNECTION|ETIMEDOUT|ESOCKET|ECONNRESET|EDNS|ECONNREFUSED)$/.test(String(e?.code || ''))) throw new MailError(msg, { temporary: true });
    throw new MailError(smtpHelp(cfg, code, msg).slice(0, 700));
  }
}

// Sends one email that this copy of the app has claimed (status 'sending') and records what happened.
// Returns 'sent', 'failed', 'queued' (will be tried again) or 'quota' (the service has no room left right now).
async function deliver(row, cfg) {
  try {
    const out = cfg.mode === 'resend' ? await viaResend(row, cfg) : await viaSmtp(row, cfg);
    await db.query(`update email_log set status='sent', sent_at=now(), error=null, claimed_at=null, provider=$2, provider_id=$3 where id=$1`, [row.id, cfg.mode, out.id]);
    return 'sent';
  } catch (e) {
    const err = e instanceof MailError ? e : new MailError(String(e?.message || e).slice(0, 400));
    if (err.quota || (err.temporary && row.attempts < MAX_ATTEMPTS)) {
      await db.query(`update email_log set status='queued', error=$2, claimed_at=null where id=$1`, [row.id, err.message]);
      return err.quota ? 'quota' : 'queued';
    }
    const why = err.temporary ? `${err.message} (gave up after ${MAX_ATTEMPTS} tries)` : err.message;
    await db.query(`update email_log set status='failed', error=$2, claimed_at=null where id=$1`, [row.id, why.slice(0, 800)]);
    return 'failed';
  }
}

/* ---------- The queue ---------- */
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// How long one request may spend sending. Vercel's Hobby plan stops a function after 300 seconds, so stay well inside it.
export const mailBudget = () => Number(process.env.MAIL_BUDGET_MS) || 240000;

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
  const mail = await getMail();
  if (!mail.on) return { ...out, stopped: 'off' };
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
    const r = await deliver(row, mail);
    if (r === 'sent') { out.sent++; trouble = 0; }
    else if (r === 'failed') { out.failed++; trouble = 0; }
    else if (r === 'quota') { out.stopped = 'quota'; break; }
    else if (++trouble >= 3) { out.stopped = 'service'; break; }
    if (mail.gapMs) await sleep(mail.gapMs);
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
