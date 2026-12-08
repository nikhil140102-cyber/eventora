import Link from 'next/link';
import EventFrame, { loadAdminEvent } from '@/components/EventFrame.js';
import { sendBulkEmail } from '@/app/actions/bulkmail.js';
import { db } from '@/lib/db.js';

export const dynamic = 'force-dynamic';

const GROUPS = [
  ['all', 'Everyone registered (not cancelled or rejected)', `r.status not in ('cancelled','rejected')`],
  ['confirmed', 'Confirmed', `r.status = 'confirmed'`],
  ['pending', 'Pending', `r.status = 'pending'`],
  ['waitlisted', 'Waitlisted', `r.status = 'waitlisted'`],
  ['not_checked_in', 'Not checked in yet', `r.status in ('confirmed','pending') and r.checked_in_at is null`],
  ['checked_in', 'Checked in (attended)', `r.status = 'attended'`],
  ['rejected', 'Rejected', `r.status = 'rejected'`],
  ['no_documents', 'People with no ID document yet', `r.status in ('confirmed','attended') and not exists (select 1 from guest_documents d where d.registration_id = r.id)`],
];
const FIELDS = ['name', 'email', 'company', 'event', 'date', 'venue', 'join_link', 'status', 'password', 'expires', 'login_url', 'register_url', 'forgot_url', 'review_url'];

export default async function EmailTab({ params, searchParams }) {
  const { slug } = await params;
  const sp = await searchParams;
  const { event: e } = await loadAdminEvent(slug, 'email.send');
  const [templates, counts, guestCount] = await Promise.all([
    db.rows(`select key, description, subject, body from email_templates order by (key like 'bulk\\_%') desc, key`),
    Promise.all(GROUPS.map(async ([k, , cond]) => [k, (await db.one(`select count(*)::int as n from registrations r join users u on u.id = r.user_id where r.event_id = $1 and u.status = 'active' and ${cond}`, [e.id])).n])),
    db.one(`select count(*)::int as n from guests where event_id = $1 and email <> ''`, [e.id]),
  ]);
  const count = Object.fromEntries(counts);
  const picked = templates.find((t) => t.key === sp.template) || null;

  return (
    <EventFrame event={e} tab="email" sp={sp}>
      <div className="grid wide-narrow">
        <div>
          <form method="get" className="card">
            <h2>1. Start from a sample</h2>
            <p className="muted small">Pick a sample to load its wording, then change anything you like. Samples live on the <Link href="/admin/emails">Emails page</Link>.</p>
            <div className="row">
              <select name="template" defaultValue={picked?.key || ''} style={{ flex: 1, minWidth: 220 }}>
                <option value="">Write my own</option>
                {templates.map((t) => <option key={t.key} value={t.key}>{t.key.startsWith('bulk_') ? `Sample: ${t.key.replace('bulk_', '').replace(/_/g, ' ')}` : t.key.replace(/_/g, ' ')}</option>)}
              </select>
              <button className="secondary small" style={{ marginTop: 0 }}>Load</button>
            </div>
            {picked ? <p className="muted small" style={{ marginTop: 8 }}>{picked.description}</p> : null}
          </form>

          <form action={sendBulkEmail} className="card" key={picked?.key || 'own'}>
            <h2>2. Write and send</h2>
            <input type="hidden" name="event_id" value={e.id} />
            <input type="hidden" name="template" value={picked?.key || ''} />
            <label htmlFor="group">Send to</label>
            <select id="group" name="group" defaultValue={GROUPS.some(([k]) => k === sp.group) ? sp.group : 'all'}>
              {GROUPS.map(([k, label]) => <option key={k} value={k}>{label} ({count[k]})</option>)}
              <option value="guests">Guest list, people with an email ({guestCount.n})</option>
              <option value="none">Only the extra addresses below</option>
            </select>
            <label htmlFor="extra">Extra email addresses (optional)</label>
            <textarea id="extra" name="extra" placeholder="One per line, or separated by commas" style={{ minHeight: 64 }} />
            <label htmlFor="subject">Subject</label>
            <input id="subject" name="subject" defaultValue={picked?.subject || ''} required />
            <label htmlFor="body">Message</label>
            <textarea id="body" name="body" defaultValue={picked?.body || ''} style={{ minHeight: 260 }} required />
            <label className="tog" style={{ marginTop: 12 }}><input type="checkbox" name="only_new" defaultChecked /><i /> If the message contains {'{{password}}'}, skip people who have already logged in</label>
            <div className="row" style={{ marginTop: 6 }}>
              <button name="mode" value="test" className="secondary">Send a test to me</button>
              <button name="mode" value="send">Send emails</button>
            </div>
            <p className="muted small" style={{ marginTop: 10 }}>Send a test first. Sending cannot be undone. Up to 500 people at a time.</p>
          </form>
        </div>

        <div>
          <div className="card flat">
            <h2>Fill-in fields</h2>
            <p className="muted small">Type these anywhere in the subject or message. Each person gets their own details.</p>
            <p>{FIELDS.map((f) => <code key={f} style={{ display: 'inline-block', margin: '2px 4px 2px 0', background: 'var(--paper2)', padding: '1px 7px', borderRadius: 6 }}>{`{{${f}}}`}</code>)}</p>
          </div>
          <div className="card flat" style={{ marginTop: 18 }}>
            <h2>Sending different logins</h2>
            <p className="muted small">Load the <b>login credentials</b> sample. Because it contains <code>{'{{password}}'}</code>, every person gets a new temporary password of their own, set at the moment their email is sent. Team accounts (admin, staff, owner) are never changed, and people with no account yet are skipped.</p>
            <p className="muted small">Using the import with &quot;Do not email yet&quot;? This is the step that sends those logins.</p>
          </div>
          <div className="card flat" style={{ marginTop: 18 }}>
            <h2>After you send</h2>
            <p className="muted small">Every email is listed on the <Link href="/admin/emails">Emails page</Link> under Recently sent. On localhost they are also readable at <Link href="/dev/mailbox">/dev/mailbox</Link>.</p>
          </div>
        </div>
      </div>
    </EventFrame>
  );
}
