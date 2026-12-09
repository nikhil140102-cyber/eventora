import Dash from '@/components/Dash.js';
import { Alert, Badge, PageHead } from '@/components/ui.js';
import { saveTemplate, sendTestEmail } from '@/app/actions/admin.js';
import { requireUser } from '@/lib/auth.js';
import { can, clientFilterNoPlatform, isPlatformUser } from '@/lib/permissions.js';
import { db } from '@/lib/db.js';
import { fmt } from '@/lib/format.js';
import { redirect } from 'next/navigation';

export const dynamic = 'force-dynamic';

export default async function EmailsPage({ searchParams }) {
  const sp = await searchParams;
  const user = await requireUser();
  if (!(await can(user.id, 'email.view'))) redirect('/forbidden');
  // The wording of the emails is shared by every client, so only a Super Admin edits it. An admin reads it and sees their own client's sent emails.
  const canEdit = (await can(user.id, 'email.template')) && (await isPlatformUser(user.id));
  const scope = await clientFilterNoPlatform(user.id);
  const templates = await db.rows('select * from email_templates order by key');
  const log = await db.rows(
    'select id, to_email, subject, status, created_at from email_log where ($1::uuid[] is null or client_id = any($1::uuid[])) order by created_at desc limit 30',
    [scope]
  );
  return (
    <Dash active="emails">
      <PageHead title="Emails" sub="Edit the wording of every email, including the samples used by each event's Email tab. Placeholders: {{name}}, {{email}}, {{company}}, {{event}}, {{date}}, {{venue}}, {{join_link}} (the online link, empty for in-person events), {{password}}, {{login_url}}, {{register_url}}, {{expires}}, {{review_url}}, and {{access}} (the login block in the acceptance email)." />
      <Alert error={sp.error} notice={sp.notice} />
      <div className={`card flat mailstate ${process.env.SMTP_URL ? 'ok' : 'warn'}`}>
        <div>
          <b>{process.env.SMTP_URL ? 'Email sending is on' : 'Email sending is not set up'}</b>
          <p className="muted small" style={{ margin: '2px 0 0' }}>{process.env.SMTP_URL ? 'Emails are saved in the list below and sent through your mail server.' : 'Right now emails are only saved in the list below and nobody receives them. Add SMTP_URL (and MAIL_FROM) in your Vercel settings to send them for real.'}</p>
        </div>
        {canEdit ? <form action={sendTestEmail}><button className="small secondary" style={{ marginTop: 0 }}>Send me a test email</button></form> : null}
      </div>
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
          <tbody>{log.map((m) => <tr key={m.id}><td className="small nowrap">{fmt(m.created_at)}</td><td>{m.to_email}</td><td>{m.subject}</td><td><Badge>{m.status}</Badge></td></tr>)}</tbody></table>
      </div>
    </Dash>
  );
}
