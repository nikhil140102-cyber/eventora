import Link from 'next/link';
import EventFrame, { loadAdminEvent } from '@/components/EventFrame.js';
import { decideRequest } from '@/app/actions/requests.js';
import { eventRequests, kindLabel, statusLabel } from '@/lib/requests.js';

export const dynamic = 'force-dynamic';

const when = (d, tz) => new Date(d).toLocaleString('en-IN', { timeZone: tz || 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true }).replace(/\bam\b/, 'AM').replace(/\bpm\b/, 'PM');
const needed = (ymd) => new Date(`${ymd}T00:00:00Z`).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });

// What guests and clients asked for (a cab, a hotel, anything else) and what the team answered.
export default async function RequestsTab({ params, searchParams }) {
  const { slug } = await params;
  const sp = await searchParams;
  const { event: e } = await loadAdminEvent(slug, 'request.manage');
  const all = await eventRequests(e.id);
  const show = ['open', 'answered'].includes(sp.show) ? sp.show : 'all';
  const rows = all.filter((r) => (show === 'open' ? r.status === 'pending' : show === 'answered' ? r.status !== 'pending' : true));
  const open = all.filter((r) => r.status === 'pending').length;
  const base = `/admin/events/${e.slug}/requests`;
  return (
    <EventFrame event={e} tab="requests" sp={sp}>
      <div className="card">
        <div className="toolbar">
          <b>Requests</b>
          <span className="muted small">{open} waiting for an answer · {all.length} in all</span>
          <span className="rq-filter">
            <Link href={base} className={show === 'all' ? 'on' : ''}>All</Link>
            <Link href={`${base}?show=open`} className={show === 'open' ? 'on' : ''}>Waiting ({open})</Link>
            <Link href={`${base}?show=answered`} className={show === 'answered' ? 'on' : ''}>Answered</Link>
          </span>
        </div>
        <p className="muted small">Guests ask from the Requests tab of their portal, and clients from the client view. Approve or decline, and add a short reply: the person sees it there and in their notifications.</p>
        {rows.length === 0 ? <div className="empty">{all.length === 0 ? 'No requests yet.' : 'Nothing to show here.'}</div> : null}
        <div className="rq-admin">
          {rows.map((r) => (
            <div key={r.id} className={`rq-item ${r.status}`} data-request={r.status}>
              <div className="rq-top">
                <b>{kindLabel(r.kind)}</b>
                <span className="rq-who">{r.who || r.email}{r.company ? ` · ${r.company}` : ''} <span className="rq-src">{r.source === 'client' ? 'Client' : 'Guest'}</span></span>
                <span className={`rq-st ${r.status}`}>{statusLabel(r.status)}</span>
              </div>
              <p className="rq-d">{r.details}</p>
              <div className="rq-meta">Sent {when(r.created_at, e.timezone)}{r.needed_on ? ` · needed by ${needed(r.needed_on)}` : ''}{r.email ? ` · ${r.email}` : ''}</div>
              {r.status === 'pending' ? (
                <form action={decideRequest} className="rq-decide">
                  <input type="hidden" name="id" value={r.id} />
                  <input type="text" name="reply" maxLength={500} placeholder="Reply to them (optional), for example: cab booked, driver will call you" aria-label="Reply" />
                  <button name="decision" value="approve">Approve</button>
                  <button name="decision" value="decline" className="secondary">Decline</button>
                </form>
              ) : (
                <div className="rq-reply">
                  {r.status === 'cancelled' ? 'The person took this request back.' : <><b>{statusLabel(r.status)}{r.decided_by_name ? ` by ${r.decided_by_name}` : ''}{r.decided_at ? ` on ${when(r.decided_at, e.timezone)}` : ''}.</b>{r.reply ? <> Reply: {r.reply}</> : null}</>}
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
    </EventFrame>
  );
}
