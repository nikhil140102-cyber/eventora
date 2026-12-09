import { db } from './db.js';

export function render(text, vars) {
  return String(text).replace(/\{\{\s*(\w+)\s*\}\}/g, (_, k) => (vars[k] ?? ''));
}

export const appUrl = () => (process.env.APP_URL || 'http://localhost:3000').replace(/\/$/, '');

// Every email is saved to email_log. On localhost that is the "inbox" (see /dev/mailbox).
// If SMTP_URL is set, the email is also sent for real.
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

export async function sendEmail({ to, subject, body, templateKey = null, attachment = null, clientId = null, eventId = null }) {
  let client = clientId;
  if (!client && eventId) client = (await db.one('select client_id from events where id = $1', [eventId]))?.client_id || null;
  if (!client) client = await clientOfRecipient(to);
  const row = await db.one(
    `insert into email_log (to_email, subject, body, template_key, status, attachment_name, attachment_text, client_id, event_id) values ($1,$2,$3,$4,'logged',$5,$6,$7,$8) returning id`,
    [to, subject, body, templateKey, attachment?.filename ?? null, attachment?.text ?? null, client, eventId || null]
  );
  if (process.env.SMTP_URL) {
    try {
      const nodemailer = (await import('nodemailer')).default;
      const transport = nodemailer.createTransport(process.env.SMTP_URL);
      await transport.sendMail({
        from: process.env.MAIL_FROM || 'Eventora <no-reply@eventora.example>',
        to,
        subject,
        text: body,
        ...(attachment
          ? { attachments: [{ filename: attachment.filename, content: attachment.text, contentType: attachment.contentType || 'text/calendar; charset=utf-8; method=PUBLISH' }] }
          : {}),
      });
      await db.query(`update email_log set status='sent' where id=$1`, [row.id]);
    } catch (e) {
      await db.query(`update email_log set status='failed', error=$2 where id=$1`, [row.id, String(e.message).slice(0, 500)]);
    }
  }
  return row.id;
}

export async function sendTemplate(key, to, vars, { attachment = null, clientId = null, eventId = null } = {}) {
  const t = await db.one('select subject, body from email_templates where key=$1', [key]);
  if (!t) throw new Error(`Missing email template: ${key}`);
  return sendEmail({ to, subject: render(t.subject, vars), body: render(t.body, vars), templateKey: key, attachment, clientId, eventId });
}
