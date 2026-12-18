import Link from 'next/link';
import EventFrame, { loadAdminEvent } from '@/components/EventFrame.js';
import { cancelScheduledEmail, retryFailedEmails, sendBulkEmail, sendWaitingEmails } from '@/app/actions/bulkmail.js';
import { Badge } from '@/components/ui.js';
import { db } from '@/lib/db.js';
import { fmt } from '@/lib/format.js';
import { getMail, queueCounts } from '@/lib/mail.js';
import { GROUP_LABEL, dayShift, todayIn, ymdOf } from '@/lib/bulksend.js';
import { PLAN_HELP } from '@/lib/guestplan.js';
import EmailAttachments from '@/components/EmailAttachments.js';
import { ATTACH_ACCEPT, ATTACH_MAX_FILE, ATTACH_MAX_FILES, ATTACH_MAX_TOTAL } from '@/lib/attachments.js';
import { CHUNK_BYTES } from '@/lib/media.js';

export const dynamic = 'force-dynamic';
// Sending a few hundred emails takes a while. This is the longest Vercel's free plan allows.
export const maxDuration = 300;

const GROUPS = [
  ['all', 'Registered people only (not cancelled or rejected)', `r.status not in ('cancelled','rejected')`],
  ['confirmed', 'Confirmed', `r.status = 'confirmed'`],
  ['pending', 'Pending', `r.status = 'pending'`],
  ['waitlisted', 'Waitlisted', `r.status = 'waitlisted'`],
  ['not_checked_in', 'Not checked in yet', `r.status in ('confirmed','pending') and r.checked_in_at is null`],
  ['checked_in', 'Checked in (attended)', `r.status = 'attended'`],
  ['rejected', 'Rejected', `r.status = 'rejected'`],
  ['no_documents', 'People with no ID document yet', `r.status in ('confirmed','attended') and not exists (select 1 from guest_documents d where d.registration_id = r.id)`],
];
// Counts people by email, so someone who is registered and also on the guest list counts once.
const EVERYONE_SQL = `select count(*)::int as n from (
    select lower(u.email) as em from registrations r join users u on u.id = r.user_id where r.event_id = $1 and u.status = 'active' and r.status not in ('cancelled','rejected')
    union
    select lower(btrim(g.email)) from guests g where g.event_id = $1 and btrim(g.email) <> ''
  ) x`;
const SEND_TO = ['everyone', 'hosts', 'guests', 'none', ...GROUPS.map(([k]) => k)];
const FIELDS = ['name', 'email', 'company', 'event', 'date', 'venue', 'join_link', 'status', 'password', 'expires', 'login_url', 'register_url', 'forgot_url', 'review_url'];
const PLAN = Object.keys(PLAN_HELP);
// When a scheduled message goes out, counted back from the event's first day.
const BEFORE = [['d7', '7 days before the event'], ['d3', '3 days before the event'], ['d1', '1 day before the event'], ['d0', 'On the day of the event']];

export default async function EmailTab({ params, searchParams }) {
  const { slug } = await params;
  const sp = await searchParams;
  const { event: e } = await loadAdminEvent(slug, 'email.send');
  const info = await getMail();
  const tz = e.timezone || 'Asia/Kolkata';
  const today = todayIn(tz);
  const eventDay = e.starts_at ? todayIn(tz, e.starts_at) : null;
  const [templates, counts, guestCount, everyoneCount, hostCount, queue, failedMails, jobs] = await Promise.all([
    db.rows(`select key, description, subject, body from email_templates order by (key like 'bulk\\_%') desc, key`),
    Promise.all(GROUPS.map(async ([k, , cond]) => [k, (await db.one(`select count(*)::int as n from registrations r join users u on u.id = r.user_id where r.event_id = $1 and u.status = 'active' and ${cond}`, [e.id])).n])),
    db.one(`select count(*)::int as n from guests where event_id = $1 and btrim(email) <> ''`, [e.id]),
    db.one(EVERYONE_SQL, [e.id]),
    db.one(`select count(*)::int as n from guests where event_id = $1 and side = 'host' and btrim(email) <> ''`, [e.id]),
    queueCounts(e.id),
    db.rows(`select id, to_email, subject, error, created_at from email_log where event_id = $1 and status = 'failed' and created_at > now() - interval '7 days' order by created_at desc limit 20`, [e.id]),
    db.rows(`select id, subject, grp, send_on, status, result, created_at, coalesce(array_length(files, 1), 0)::int as file_n from email_jobs where event_id = $1 order by (status = 'scheduled') desc, send_on desc limit 12`, [e.id]),
  ]);
  const count = Object.fromEntries(counts);
  const picked = templates.find((t) => t.key === sp.template) || null;

  return (
    <EventFrame event={e} tab="email" sp={sp}>
      <div className="grid wide-narrow">
        <div>
          <div className={`card flat mailstate ${info.on ? (info.warning ? 'warn' : 'ok') : 'warn'}`}>
            <div>
              <b>{info.on ? `Emails are sent through ${info.service}` : 'Email sending is not set up yet'}</b>
              <p className="muted small" style={{ margin: '2px 0 0' }}>
                {info.on
                  ? <>From <b>{info.from}</b>. If the daily limit of your mail plan is reached, the rest wait and go out by themselves later.</>
                  : <>Emails are only saved (on localhost, in <Link href="/dev/mailbox">/dev/mailbox</Link>). A Super Admin can switch real sending on under <Link href="/admin/platform#email">Platform &gt; Email</Link>.</>}
              </p>
              {info.warning ? <p className="small" style={{ margin: '6px 0 0', color: 'var(--amber)' }}>{info.warning}</p> : null}
            </div>
          </div>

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
            <select id="group" name="group" defaultValue={SEND_TO.includes(sp.group) ? sp.group : 'everyone'}>
              <option value="everyone">Everyone: registered people, guests and hosts ({everyoneCount.n})</option>
              {GROUPS.map(([k, label]) => <option key={k} value={k}>{label} ({count[k]})</option>)}
              <option value="hosts">Hosts only ({hostCount.n})</option>
              <option value="guests">Guest list, people with an email ({guestCount.n}), hosts included</option>
              <option value="none">Only the extra addresses below</option>
            </select>
            <p className="muted small" style={{ margin: '6px 0 0' }}>Guests and hosts you add under Guests are included in <b>Everyone</b>. A message with {'{{password}}'} only reaches people who have an account: guests and hosts without one are skipped, and the result tells you how many.</p>
            <label htmlFor="extra">Extra email addresses (optional)</label>
            <textarea id="extra" name="extra" placeholder="One per line, or separated by commas" style={{ minHeight: 64 }} />
            <label htmlFor="subject">Subject</label>
            <input id="subject" name="subject" defaultValue={picked?.subject || ''} required />
            <label htmlFor="body">Message</label>
            <textarea id="body" name="body" defaultValue={picked?.body || ''} style={{ minHeight: 260 }} required />
            <EmailAttachments eventId={e.id} accept={ATTACH_ACCEPT} maxFiles={ATTACH_MAX_FILES} maxFileMb={ATTACH_MAX_FILE / 1048576} maxTotalMb={ATTACH_MAX_TOTAL / 1048576} chunkBytes={CHUNK_BYTES} />
            <label className="tog" style={{ marginTop: 12 }}><input type="checkbox" name="only_new" defaultChecked /><i /> If the message contains {'{{password}}'}, skip people who have already logged in</label>
            <details className="card flat" style={{ marginTop: 12 }}>
              <summary style={{ cursor: 'pointer' }}><b>Send it later instead</b> <span className="muted small">(optional)</span></summary>
              <label htmlFor="sched">When</label>
              <select id="sched" name="sched" defaultValue="">
                <option value="">Choose when…</option>
                {BEFORE.map(([k, label]) => {
                  const day = eventDay ? dayShift(eventDay, -Number(k.slice(1))) : null;
                  return <option key={k} value={k} disabled={!day || day <= today}>{label}{day ? ` (${day})` : ''}</option>;
                })}
                <option value="date">On a day I pick</option>
              </select>
              <label htmlFor="send_on">The day (only for &quot;On a day I pick&quot;)</label>
              <input id="send_on" name="send_on" type="date" min={dayShift(today, 1)} />
              <p className="muted small" style={{ marginTop: 8 }}>It goes out that morning, around 8 am India time. Who gets it, and each person&apos;s itinerary, are worked out on that day, so people added or changed until then are included. A message with {'{{password}}'} cannot be scheduled.</p>
            </details>
            <div className="row" style={{ marginTop: 10 }}>
              <button name="mode" value="test" className="secondary">Send a test to me</button>
              <button name="mode" value="send">Send now</button>
              <button name="mode" value="schedule" className="secondary">Schedule it</button>
            </div>
            <p className="muted small" style={{ marginTop: 10 }}>Send a test first. Sending cannot be undone. Up to 500 people at a time. A message that uses the itinerary fields skips anyone who has nothing planned.</p>
          </form>

          {jobs.length ? (
            <div className="card tight">
              <div className="toolbar"><b>Scheduled messages</b></div>
              <table className="tbl-pad"><thead><tr><th>Goes out</th><th>To</th><th>Subject</th><th>Status</th><th /></tr></thead>
                <tbody>{jobs.map((j) => (
                  <tr key={j.id}>
                    <td className="small nowrap">{ymdOf(j.send_on)}</td>
                    <td className="small">{GROUP_LABEL[j.grp] || j.grp}</td>
                    <td>{j.subject}{j.file_n ? <div className="muted small">{j.file_n} attached file{j.file_n === 1 ? '' : 's'}</div> : null}{j.result ? <div className="muted small">{j.result}</div> : null}</td>
                    <td><Badge>{j.status}</Badge></td>
                    <td>{j.status === 'scheduled' ? <form action={cancelScheduledEmail}><input type="hidden" name="job_id" value={j.id} /><button className="small secondary" style={{ marginTop: 0 }}>Cancel</button></form> : null}</td>
                  </tr>
                ))}</tbody></table>
            </div>
          ) : null}

          {info.on && (queue.waiting || queue.failed) ? (
            <div className="card tight">
              <div className="toolbar"><b>Waiting and failed</b></div>
              <div style={{ padding: '0 16px 14px' }}>
                {queue.waiting ? (
                  <form action={sendWaitingEmails} className="row" style={{ alignItems: 'center' }}>
                    <input type="hidden" name="event_id" value={e.id} />
                    <span><b>{queue.waiting}</b> waiting to be sent (the time ran out, or the mail service was busy).</span>
                    <button className="small" style={{ marginTop: 0 }}>Send waiting emails</button>
                  </form>
                ) : null}
                {queue.failed ? (
                  <form action={retryFailedEmails} className="row" style={{ alignItems: 'center', marginTop: queue.waiting ? 10 : 0 }}>
                    <input type="hidden" name="event_id" value={e.id} />
                    <span><b>{queue.failed}</b> failed in the last 7 days.</span>
                    <button className="small secondary" style={{ marginTop: 0 }}>Retry failed</button>
                  </form>
                ) : null}
                {failedMails.length ? (
                  <table className="tbl-pad" style={{ marginTop: 10 }}><thead><tr><th>When</th><th>To</th><th>Why it failed</th></tr></thead>
                    <tbody>{failedMails.map((m) => <tr key={m.id}><td className="small nowrap">{fmt(m.created_at, tz)}</td><td>{m.to_email}</td><td className="small">{m.error || 'Unknown error'}</td></tr>)}</tbody></table>
                ) : null}
              </div>
            </div>
          ) : null}
        </div>

        <div>
          <div className="card flat">
            <h2>Fill-in fields</h2>
            <p className="muted small">Type these anywhere in the subject or message. Each person gets their own details.</p>
            <p>{FIELDS.map((f) => <code key={f} style={{ display: 'inline-block', margin: '2px 4px 2px 0', background: 'var(--paper2)', padding: '1px 7px', borderRadius: 6 }}>{`{{${f}}}`}</code>)}</p>
          </div>
          <div className="card flat" style={{ marginTop: 18 }}>
            <h2>Each person&apos;s own plan</h2>
            <p className="muted small">These fill in the plan of that person: what they see on their own event page, with times in the event&apos;s time zone. Cancelled bookings are left out. People with nothing planned are skipped.</p>
            <table><tbody>{PLAN.map((f) => <tr key={f}><td style={{ paddingRight: 10 }}><code style={{ background: 'var(--paper2)', padding: '1px 7px', borderRadius: 6 }}>{`{{${f}}}`}</code></td><td className="muted small">{PLAN_HELP[f]}</td></tr>)}</tbody></table>
            <p className="muted small" style={{ marginTop: 8 }}>Try the <b>your itinerary</b> and <b>reminder tomorrow</b> samples. &quot;Send a test to me&quot; shows a sample plan if you have none of your own.</p>
          </div>
          <div className="card flat" style={{ marginTop: 18 }}>
            <h2>Sending different logins</h2>
            <p className="muted small">Load the <b>login credentials</b> sample. Because it contains <code>{'{{password}}'}</code>, every person gets a new temporary password of their own, set at the moment their email is sent. Team accounts (admin, staff, owner) are never changed, and people with no account yet are skipped (a guest or host whose email matches an account does get one).</p>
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
