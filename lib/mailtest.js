import { db } from './db.js';
import { audit } from './audit.js';
import { getMail, sendEmail } from './mail.js';

// Sends a short test email to `user` and says plainly whether it really went out: returns { notice } or { error } for a page. Not a 'use server' file.
export async function runMailTest(user) {
  const mail = await getMail();
  if (!mail.on) {
    return { error: mail.problem ? `Email sending is not working yet: ${mail.problem}` : 'Email sending is not switched on yet: nothing is entered under Platform > Email, and neither RESEND_API_KEY nor SMTP_URL is set on the server, so emails are only saved in the list below.' };
  }
  const id = await sendEmail({ to: user.email, subject: 'Eventora test email', body: 'If you can read this, Eventora can send email. No action needed.', templateKey: 'test' });
  const row = await db.one('select status, error from email_log where id = $1', [id]);
  await audit(db, user.id, 'email.test_sent', 'email', String(id), { status: row?.status });
  if (row?.status === 'sent') {
    return { notice: `Test email sent to ${user.email}. Check that inbox (and spam).${mail.trySender ? ' Resend\'s test sender only reaches your own Resend account address, so use an address on your verified domain as the From address to send to guests.' : ''}` };
  }
  if (row?.status === 'queued') return { error: `The mail service did not take the test email yet (${row.error || 'it was busy or at its limit'}). It is waiting in the queue; press Send waiting emails to try again.` };
  return { error: `The test email failed: ${row?.error || 'unknown error'}. ${mail.source === 'app' ? 'Check the settings under Platform > Email.' : `Check ${mail.mode === 'resend' ? 'RESEND_API_KEY and MAIL_FROM' : 'SMTP_URL and MAIL_FROM'}.`}` };
}
