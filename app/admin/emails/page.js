import Link from 'next/link';
import Dash from '@/components/Dash.js';
import { Alert, Badge, PageHead } from '@/components/ui.js';
import { saveTemplate, sendTestEmail } from '@/app/actions/admin.js';
import { retryAllFailedEmails, sendAllWaitingEmails } from '@/app/actions/bulkmail.js';
import { getMail, queueCounts } from '@/lib/mail.js';
import { requireUser } from '@/lib/auth.js';
import { can, clientFilterNoPlatform, isPlatformUser } from '@/lib/permissions.js';
import { db } from '@/lib/db.js';
import { fmt } from '@/lib/format.js';
import { redirect } from 'next/navigation';

export const dynamic = 'force-dynamic';
// Sending the waiting emails can take a while. This is the longest Vercel's free plan allows.
export const maxDuration = 300;

export default async function EmailsPage({ searchParams }) {
  const sp = await searchParams;
  const user = await requireUser();
  if (!(await can(user.id, 'email.view'))) redirect('/forbidden');
  // The wording of the emails is shared by every client, so only a Super Admin edits it. An admin reads it and sees their own client's sent emails.
  const platform = await isPlatformUser(user.id);
  const canEdit = (await can(user.id, 'email.template')) && platform;
  const info = await getMail();
  const queue = platform ? await queueCounts(null) : null;
  const scope = await clientFilterNoPlatform(user.id);
  const templates = await db.rows('select * from email_templates order by key');
  const log = await db.rows(
    'select id, to_email, subject, status, error, created_at from email_log where ($1::uuid[] is null or client_id = any($1::uuid[])) order by created_at desc limit 30',
    [scope]
  );
  return (
    <Dash active="emails">
      <PageHead title="Emails" sub="Edit the wording of every email, including the samples used by each event's Email tab. Placeholders: {{name}}, {{email}}, {{company}}, {{event}}, {{date}}, {{venue}}, {{join_link}} (the online link, empty for in-person events), {{password}}, {{login_url}}, {{register_url}}, {{expires}}, {{review_url}}, and {{access}} (the login block in the acceptance email). The event Email tab also fills in each person's plan: {{itinerary}}, {{itinerary_today}}, {{itinerary_tomorrow}}, {{travel}} and {{meals}}." />
      <Alert error={sp.error} notice={sp.notice} />
      <div className={`card flat mailstate ${info.on && !info.warning ? 'ok' : 'warn'}`}>
        <div>
          <b>{info.on ? `Email sending is on (${info.service})` : 'Email sending is not set up'}</b>
          <p className="muted small" style={{ margin: '2px 0 0' }}>
            {info.on
              ? <>Emails are saved in the list below and sent from <b>{info.from}</b>{info.replyTo ? <>, replies go to <b>{info.replyTo}</b></> : null}.</>
              : <>Right now emails are only saved in the list below and nobody receives them. A Super Admin switches sending on under <Link href="/admin/platform#email">Platform &gt; Email</Link>: choose Outlook, Gmail, Resend or another mail server and type the login in. (Or set RESEND_API_KEY or SMTP_URL on the server.)</>}
          </p>
          {info.warning ? <p className="small" style={{ margin: '6px 0 0', color: 'var(--amber)' }}>{info.warning}</p> : null}
          {platform ? <p className="muted small" style={{ margin: '6px 0 0' }}>Scheduled messages and waiting emails are sent by a daily job: {process.env.CRON_SECRET ? 'it is switched on (CRON_SECRET is set).' : 'it is off until CRON_SECRET is set on the server (the one setting that cannot be typed into the app).'}</p> : null}
        </div>
        {canEdit ? <form action={sendTestEmail}><button className="small secondary" style={{ marginTop: 0 }}>Send me a test email</button></form> : null}
      </div>
      {platform && info.on && queue && (queue.waiting || queue.failed) ? (
        <div className="card flat">
          {queue.waiting ? (
            <form action={sendAllWaitingEmails} className="row" style={{ alignItems: 'center' }}>
              <span><b>{queue.waiting}</b> email{queue.waiting === 1 ? ' is' : 's are'} waiting to be sent, across all events.</span>
              <button className="small" style={{ marginTop: 0 }}>Send waiting emails</button>
            </form>
          ) : null}
          {queue.failed ? (
            <form action={retryAllFailedEmails} className="row" style={{ alignItems: 'center', marginTop: queue.waiting ? 10 : 0 }}>
              <span><b>{queue.failed}</b> failed in the last 7 days.</span>
              <button className="small secondary" style={{ marginTop: 0 }}>Retry failed</button>
            </form>
          ) : null}
        </div>
      ) : null}
      <div className="grid even">
        {templates.map((t) => (
          <form key={t.key} action={saveTemplate} className="card flat">
            <input type="hidden" name="key" value={t.key} />
            <h3>{t.key}</h3><p className="muted small">{t.description}</p>
            <label htmlFor={`s_${t.key}`}>Subject</label><input id={`s_${t.key}`} name="subject" defaultValue={t.subject} readOnly={!canEdit} />
            <label htmlFor={`b_${t.key}`}>Body</label><textarea id={`b_${t.key}`} name="body" defaultValue={t.body} style={{ minHeight: 190 }} readOnly={!canEdit} />
            {canEdit ? <button className="small">Save template</button> : null}
          </form>
        ))}
      </div>
      <div className="card tight"><div className="toolbar"><b>Recently sent</b></div>
        <table className="tbl-pad"><thead><tr><th>When</th><th>To</th><th>Subject</th><th>Status</th></tr></thead>
          <tbody>{log.map((m) => <tr key={m.id}><td className="small nowrap">{fmt(m.created_at)}</td><td>{m.to_email}</td><td>{m.subject}{m.status === 'failed' && m.error ? <div className="muted small">{m.error}</div> : null}</td><td><Badge>{m.status}</Badge></td></tr>)}</tbody></table>
      </div>
    </Dash>
  );
}
