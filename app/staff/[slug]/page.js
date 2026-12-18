import { notFound, redirect } from 'next/navigation';
import Link from 'next/link';
import Dash from '@/components/Dash.js';
import LiveResults from '@/components/LiveResults.js';
import { Alert, Badge, PageHead, Progress, Stat } from '@/components/ui.js';
import { eventFeatures } from '@/lib/features.js';
import { setPollStatus } from '@/app/actions/polls.js';
import { toggleCheckIn } from '@/app/actions/staff.js';
import { requireUser } from '@/lib/auth.js';
import { can } from '@/lib/permissions.js';
import { db } from '@/lib/db.js';
import { fmt, fmtTime, whereText } from '@/lib/format.js';

export const dynamic = 'force-dynamic';

export default async function StaffEvent({ params, searchParams }) {
  const { slug } = await params;
  const sp = await searchParams;
  const user = await requireUser();
  const event = await db.one('select * from events where slug = $1 and deleted_at is null', [slug]);
  if (!event) notFound();
  if (!(await can(user.id, 'dashboard.view', event.id))) redirect('/forbidden');

  const [canRegs, canCheckin, canGuests, canPolls, canAdmin, canReception] = await Promise.all(
    ['registration.view', 'registration.checkin', 'guest.view', 'poll.control', 'event.edit', 'reception.desk'].map((p) => can(user.id, p, event.id))
  );
  const stats = await db.one('select * from v_event_dashboard where event_id = $1', [event.id]);
  const q = String(sp.q || '').trim();
  const regs = canRegs
    ? await db.rows(
        `select r.id, r.status, r.checked_in_at, u.full_name, u.email, u.company
           from registrations r join users u on u.id = r.user_id
          where r.event_id = $1 and ($2 = '' or u.full_name ilike $3 or u.email ilike $3 or u.company ilike $3)
          order by (r.status = 'attended'), u.full_name limit 60`,
        [event.id, q, `%${q}%`]
      )
    : [];
  const guests = canGuests ? await db.rows('select * from guests where event_id = $1 order by full_name', [event.id]) : [];
  const showPolls = canPolls && (await eventFeatures(event.id)).has('polls');
  const polls = showPolls ? await db.rows('select * from polls where event_id = $1 order by created_at', [event.id]) : [];
  for (const p of polls) p.options = await db.rows('select option_id as id, label, votes from v_poll_results where poll_id = $1 order by position', [p.id]);
  const contacts = await db.rows('select * from event_contacts where event_id = $1 order by position', [event.id]);
  const here = `/staff/${event.slug}`;
  const expected = stats.attended + stats.confirmed;

  return (
    <Dash active={`event:${event.slug}`}>
      <PageHead crumb={<><Link href="/staff">Event day</Link> / {event.title}</>} title={event.title} sub={`${fmt(event.starts_at, event.timezone) || 'Date to be announced'} · ${whereText(event)}`}>
        {canAdmin ? <Link className="btn secondary small" href={`/admin/events/${event.slug}`}>Admin view</Link> : null}
        {canReception ? <Link className="btn secondary small" href={`/reception/${event.slug}`}>Registration desk</Link> : null}
      </PageHead>
      <Alert error={sp.error} notice={sp.notice} />
      <div className="grid stats">
        <Stat value={stats.registrations} label="Registered" />
        <Stat value={stats.attended} label="Checked in" note={expected ? `${Math.round((stats.attended * 100) / expected)}% of expected` : null} />
        <Stat value={stats.confirmed} label="Still to arrive" />
        <Stat value={stats.guests} label="Guests" />
        <Stat value={stats.votes} label="Poll votes" note={stats.open_polls ? `${stats.open_polls} live` : null} />
      </div>
      <div className="card flat"><div className="row between"><b>Arrival progress</b><span className="muted small">{stats.attended} of {expected}</span></div><div style={{ marginTop: 8 }}><Progress value={stats.attended} max={expected} /></div></div>

      <div className="grid wide-narrow" style={{ marginTop: 18 }}>
        {canRegs ? (
          <div className="card tight flat">
            <form className="toolbar" method="get"><input className="search" name="q" defaultValue={q} placeholder="Find a name, email or company" autoFocus={!!q} /><button className="secondary small" style={{ marginTop: 0 }}>Search</button></form>
            <table className="tbl-pad">
              <thead><tr><th>Name</th><th>Company</th><th>Status</th><th /></tr></thead>
              <tbody>{regs.map((r) => (
                <tr key={r.id}>
                  <td><b>{r.full_name}</b><div className="muted small">{r.email}</div></td><td className="muted">{r.company}</td>
                  <td><Badge>{r.status}</Badge>{r.checked_in_at ? <div className="muted small">{fmtTime(r.checked_in_at, event.timezone)}</div> : null}</td>
                  <td className="right">{canCheckin && ['confirmed', 'attended'].includes(r.status) ? (
                    <form action={toggleCheckIn}><input type="hidden" name="id" value={r.id} /><input type="hidden" name="return_to" value={here} /><input type="hidden" name="q" value={q} />
                      <button className={`small ${r.status === 'attended' ? 'secondary' : ''}`}>{r.status === 'attended' ? 'Undo' : 'Check in'}</button></form>
                  ) : null}</td>
                </tr>
              ))}</tbody>
            </table>
            {regs.length === 0 ? <div className="empty">No one matches.</div> : null}
          </div>
        ) : <div />}

        <div>
          {showPolls ? (
            <div className="card">
              <h2>Live polls</h2>
              {polls.length === 0 ? <p className="muted">No polls for this event.</p> : null}
              {polls.map((p) => (
                <div key={p.id} style={{ borderTop: '1px solid var(--line)', paddingTop: '.75rem', marginTop: '.75rem' }}>
                  <div className="row between"><b>{p.question}</b><Badge tone={p.status === 'open' ? 'live' : undefined}>{p.status}</Badge></div>
                  <LiveResults pollId={p.id} initial={{ status: p.status, options: p.options }} />
                  <div className="row" style={{ marginTop: 8 }}>
                    {['draft', 'open', 'closed'].filter((s) => s !== p.status).map((s) => (
                      <form key={s} action={setPollStatus}>
                        <input type="hidden" name="poll_id" value={p.id} /><input type="hidden" name="status" value={s} /><input type="hidden" name="return_to" value={here} />
                        <button className="small secondary">{s === 'open' ? (p.status === 'closed' ? 'Reopen' : 'Open') : s === 'closed' ? 'Close' : 'Back to draft'}</button>
                      </form>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          ) : null}
          {event.agenda ? <div className="card"><h2>Agenda</h2><p style={{ whiteSpace: 'pre-wrap', margin: 0 }}>{event.agenda}</p></div> : null}
          {contacts.length > 0 ? (
            <div className="card"><h2>Points of contact</h2>
              {contacts.map((c) => <div key={c.id} className="act-row"><div><b>{c.name}</b> {c.category ? <span className="muted">· {c.category}</span> : null}{c.role_title ? <span className="muted"> · {c.role_title}</span> : null}<div className="muted small">{[c.phone, c.email].filter(Boolean).join(' · ')}</div></div></div>)}
            </div>
          ) : null}
        </div>
      </div>

      {canGuests ? (
        <div className="card tight">
          <div className="toolbar"><b>Guest list</b></div>
          <table className="tbl-pad"><thead><tr><th>Name</th><th>Company</th><th>Status</th></tr></thead>
            <tbody>{guests.map((g) => <tr key={g.id}><td><b>{g.full_name}</b></td><td className="muted">{g.company}</td><td><Badge>{g.status}</Badge></td></tr>)}</tbody></table>
        </div>
      ) : null}
    </Dash>
  );
}
