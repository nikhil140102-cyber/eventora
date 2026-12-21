import { notFound, redirect } from 'next/navigation';
import Link from 'next/link';
import Dash from '@/components/Dash.js';
import { Alert, Badge, PageHead, Stat } from '@/components/ui.js';
import { requireUser } from '@/lib/auth.js';
import { can } from '@/lib/permissions.js';
import { db } from '@/lib/db.js';
import { fmt, whereText } from '@/lib/format.js';
import RequestBox from '@/components/RequestBox.js';
import { myRequests } from '@/lib/requests.js';

export const dynamic = 'force-dynamic';

// The customer's view of an event we run for them: how many came, who came, and what people said.
// No contact details, documents or travel information are shown here.
export default async function ClientEvent({ params, searchParams }) {
  const { slug } = await params;
  const sp = (await searchParams) || {};
  const user = await requireUser();
  const event = await db.one('select * from events where slug = $1 and deleted_at is null', [slug]);
  if (!event) notFound();
  if (!(await can(user.id, 'report.view', event.id))) redirect('/forbidden');
  const s = await db.one('select * from v_event_dashboard where event_id = $1', [event.id]);
  // The client can ask the team for something and see the answer.
  const canRequest = await can(user.id, 'request.create', event.id);
  const requests = canRequest ? await myRequests(event.id, user.id) : [];
  const people = await db.rows(
    `select u.full_name, u.company, r.status from registrations r join users u on u.id = r.user_id
      where r.event_id = $1 and r.status in ('confirmed','attended') order by u.full_name`,
    [event.id]
  );
  const ratings = await db.rows(`select prompt, answers, avg_rating from v_feedback_summary where event_id = $1 and kind = 'rating' order by position`, [event.id]);
  const comments = await db.rows(
    `select a.text_value, q.prompt from feedback_answers a
       join feedback_questions q on q.id = a.question_id join feedback_forms f on f.id = q.form_id
      where f.event_id = $1 and q.kind = 'text' and coalesce(a.text_value, '') <> '' order by a.id limit 50`,
    [event.id]
  );
  return (
    <Dash active="client">
      <PageHead crumb={<><Link href="/client">Your events</Link> / {event.title}</>} title={<>{event.title} <Badge>{event.status}</Badge></>} sub={`${fmt(event.starts_at, event.timezone) || 'Date to be announced'} · ${whereText(event)}`} />
      <Alert error={sp.error} notice={sp.notice} />
      <div className="grid stats">
        <Stat value={s.registrations} label="Registered" note={event.capacity ? `of ${event.capacity} places` : null} />
        <Stat value={s.confirmed + s.attended} label="Confirmed" />
        <Stat value={s.attended} label="Attended" />
        <Stat value={s.feedback_responses} label="Feedback replies" />
      </div>

      <div className="card tight">
        <div className="toolbar"><b>Guest list</b><span className="muted small">{people.length} confirmed {people.length === 1 ? 'guest' : 'guests'}</span></div>
        <table className="tbl-pad"><thead><tr><th>Name</th><th>Company</th><th>Status</th></tr></thead>
          <tbody>{people.map((p, i) => <tr key={i}><td><b>{p.full_name}</b></td><td className="muted">{p.company || ''}</td><td><Badge>{p.status}</Badge></td></tr>)}</tbody></table>
        {people.length === 0 ? <div className="empty">No confirmed guests yet.</div> : null}
      </div>

      {canRequest ? (
        <div className="rq-wrap">
          <RequestBox eventId={event.id} source="client" list={requests} tz={event.timezone} intro="Need something for this event? Ask us here. We will answer, and you will see it in your notifications too." />
        </div>
      ) : null}

      <div className="card">
        <h2>Feedback summary</h2>
        {ratings.length === 0 && comments.length === 0 ? <p className="muted">No feedback yet.</p> : null}
        {ratings.map((r) => (
          <div key={r.prompt} className="act-row"><div style={{ flex: 1 }}>{r.prompt}<div className="muted small">{r.answers} {r.answers === 1 ? 'answer' : 'answers'}</div></div><b className="big">{r.avg_rating ?? '–'}</b></div>
        ))}
        {comments.length > 0 ? <h2 style={{ marginTop: 18 }}>Comments</h2> : null}
        {comments.map((c, i) => <p key={i} style={{ margin: '.4rem 0' }}>&ldquo;{c.text_value}&rdquo;<br /><span className="muted small">{c.prompt}</span></p>)}
        {event.google_review_url ? <p style={{ marginTop: 14 }}><a className="btn secondary small" href={event.google_review_url} target="_blank" rel="noreferrer">See our Google reviews page</a></p> : null}
      </div>
    </Dash>
  );
}
