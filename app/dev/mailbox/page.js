import { notFound } from 'next/navigation';
import Shell from '@/components/Shell.js';
import { Badge } from '@/components/ui.js';
import { db } from '@/lib/db.js';
import { fmt } from '@/lib/format.js';

export const dynamic = 'force-dynamic';

// Local "inbox": every email the app sends is saved here. Disabled in production.
export default async function Mailbox() {
  if (process.env.NODE_ENV === 'production') notFound();
  const mails = await db.rows('select * from email_log order by created_at desc limit 50');
  return (
    <Shell>
      <h1>Local mailbox</h1>
      <p className="muted">Emails the app has sent on this machine. A Super Admin turns on real sending under Platform &gt; Email (or with SMTP_URL).</p>
      {mails.length === 0 ? <p className="card muted">No emails yet. Register for an event to see one.</p> : null}
      {mails.map((m) => (
        <div key={m.id} className="card">
          <div className="row" style={{ justifyContent: 'space-between' }}><b>{m.subject}</b><Badge>{m.status}</Badge></div>
          <p className="muted small">To {m.to_email} · {fmt(m.created_at)}</p>
          <pre className="mail">{m.body}</pre>
          {m.attachment_name ? (
            <details style={{ marginTop: 8 }}>
              <summary className="muted small">Attachment: {m.attachment_name}</summary>
              <pre className="mail">{m.attachment_text}</pre>
            </details>
          ) : null}
        </div>
      ))}
    </Shell>
  );
}
