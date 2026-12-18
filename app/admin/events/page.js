import Link from 'next/link';
import Dash from '@/components/Dash.js';
import { Alert, Badge, PageHead, Progress } from '@/components/ui.js';
import { createEvent, deleteEventForever, restoreEvent } from '@/app/actions/admin.js';
import { guard } from '@/lib/guard.js';
import { can, clientChoices, clientFilter } from '@/lib/permissions.js';
import { db } from '@/lib/db.js';
import { fmt, fmtDate, FORMATS, formatLabel, formatOf } from '@/lib/format.js';
import NewEventForm from '@/components/NewEventForm.js';
import { KINDS, FEATURES } from '@/lib/features.js';
import { binDays, binDaysLeft, purgeBin } from '@/lib/bin.js';

export const dynamic = 'force-dynamic';

// The filter chips above the list: the status of an event. "bin" shows the events that were deleted (kept for the number of days set on the Platform page).
const FILTERS = [
  ['all', 'All'],
  ['open', 'Open'],
  ['draft', 'Draft'],
  ['closed', 'Closed'],
  ['archived', 'Archived'],
];

export default async function EventsList({ searchParams }) {
  const sp = await searchParams;
  const user = await guard('event.edit', null);
  // Events that have been in the Bin for more than the set number of days are removed for good (the daily job does this too).
  await purgeBin();
  const keepDays = await binDays();
  // An admin sees only the events of their own client(s); a Super Admin sees every client's events.
  const scope = await clientFilter(user.id);
  const all = await db.rows(
    `select d.*, p.stages, p.tasks, p.done_tasks, ev.kind, ev.kind_other, ev.format, c.name as client_name, u.full_name as creator_name, ev.created_at as created_on
       from v_event_dashboard d join v_event_plan p on p.event_id = d.event_id join events ev on ev.id = d.event_id join clients c on c.id = ev.client_id left join users u on u.id = ev.created_by
      where ev.deleted_at is null and ($1::uuid[] is null or ev.client_id = any($1::uuid[]))
      order by d.starts_at nulls last`,
    [scope]
  );
  const binned = await db.rows(
    `select ev.id, ev.slug, ev.title, ev.status, ev.starts_at, ev.deleted_at, c.name as client_name, u.full_name as creator_name,
            (select count(*)::int from registrations r where r.event_id = ev.id) as registrations
       from events ev join clients c on c.id = ev.client_id left join users u on u.id = ev.created_by
      where ev.deleted_at is not null and ($1::uuid[] is null or ev.client_id = any($1::uuid[]))
      order by ev.deleted_at desc`,
    [scope]
  );
  const count = (k) => (k === 'all' ? all.length : all.filter((e) => e.status === k).length);
  const status = [...FILTERS.map(([k]) => k), 'bin'].includes(sp.status) ? sp.status : 'all';
  const events = status === 'all' || status === 'bin' ? all : all.filter((e) => e.status === status);
  const chipHref = (k) => (k === 'all' ? '/admin/events' : `/admin/events?status=${k}`);
  const canCreate = await can(user.id, 'event.create');
  const clients = canCreate ? await clientChoices(user.id) : [];
  const showClient = scope === null || clients.length > 1;
  return (
    <Dash active="events">
      <PageHead title="Events" sub="Create an event, then work through its plan stage by stage.">{canCreate ? <a className="btn" href="#new" style={{ marginTop: 0 }}>+ New event</a> : null}</PageHead>
      <Alert error={sp.error} notice={sp.notice} />
      <nav className="ev-filter" aria-label="Filter events by status">
        {FILTERS.map(([k, label]) => (
          <Link key={k} href={chipHref(k)} className={`chip-link${status === k ? ' act' : ''}`} aria-current={status === k ? 'true' : undefined}>{label} <span className="ev-count">{count(k)}</span></Link>
        ))}
        <Link href={chipHref('bin')} className={`chip-link ev-binlink${status === 'bin' ? ' act' : ''}`} aria-current={status === 'bin' ? 'true' : undefined}>Bin <span className="ev-count">{binned.length}</span></Link>
      </nav>
      {status === 'bin' ? (
        <>
          <p className="muted small">An event you delete stays here for {keepDays} days. Restore it and it comes back exactly as it was, with its guests and everything else. After {keepDays} days it is removed for good.</p>
          {binned.length === 0 ? <p className="card muted">The Bin is empty.</p> : null}
          <div className="grid two">
            {binned.map((e) => (
              <div key={e.id} className="card flat">
                <div className="row between"><h2 style={{ margin: 0 }}>{e.title}</h2><Badge>{e.status}</Badge></div>
                <p className="muted small">{showClient ? <><b>{e.client_name}</b>{' · '}</> : null}{e.starts_at ? fmt(e.starts_at) : 'Date to be announced'}{` · ${e.registrations} registered`}{e.creator_name ? ` · Created by ${e.creator_name}` : ''}</p>
                <p className="small" style={{ margin: '6px 0 10px' }}>Deleted on {fmt(e.deleted_at)}. <b>{binDaysLeft(e.deleted_at, keepDays)} {binDaysLeft(e.deleted_at, keepDays) === 1 ? 'day' : 'days'} left</b> before it is removed for good.</p>
                <div className="row" style={{ gap: 8 }}>
                  <form action={restoreEvent}><input type="hidden" name="event_id" value={e.id} /><button className="small" style={{ marginTop: 0 }} data-confirm={`“${e.title}” comes back to your events as it was, with its guests, plan and everything else.`} data-confirm-label="Restore event" data-confirm-title="Restore this event?">Restore</button></form>
                  <form action={deleteEventForever}><input type="hidden" name="event_id" value={e.id} /><button className="danger small" style={{ marginTop: 0 }} data-confirm="This removes the event for good, with its plan, guests, itinerary, budget and everything else attached to it. This cannot be undone." data-confirm-label="Delete for good" data-confirm-title={`Delete "${e.title}" for good?`}>Delete for good</button></form>
                </div>
              </div>
            ))}
          </div>
        </>
      ) : (
        <>
          {events.length === 0 ? <p className="card muted">{all.length === 0 ? 'There are no events yet.' : `There are no ${status} events.`}</p> : null}
          <div className="grid two">
            {events.map((e) => (
              <Link key={e.event_id} href={`/admin/events/${e.slug}`} style={{ color: 'inherit', textDecoration: 'none' }}>
                <div className="card hover flat">
                  <div className="row between"><h2 style={{ margin: 0 }}>{e.title}</h2><Badge>{e.status}</Badge></div>
                  <p className="muted small">{showClient ? <><b>{e.client_name}</b>{' · '}</> : null}{e.starts_at ? fmt(e.starts_at) : 'Date to be announced'}{` · ${formatLabel(e.format).replace(/ \(.*\)$/, '')}`}{e.kind === 'other' && e.kind_other ? ` · ${e.kind_other}` : ''}</p>
                  {e.creator_name || e.created_on ? <p className="muted small" style={{ margin: '2px 0 0' }}>{e.creator_name ? <>Created by <b>{e.creator_name}</b></> : null}{e.creator_name && e.created_on ? ' · ' : null}{e.created_on ? <>Created on <b>{fmtDate(e.created_on)}</b></> : null}</p> : null}
                  <div className="row" style={{ gap: 22, margin: '12px 0' }}>
                    <div><b className="big">{e.registrations}</b><div className="muted small">registered</div></div>
                    <div><b className="big">{e.attended}</b><div className="muted small">checked in</div></div>
                    <div><b className="big">{e.done_tasks}/{e.tasks}</b><div className="muted small">plan tasks</div></div>
                  </div>
                  {e.tasks ? <Progress value={e.done_tasks} max={e.tasks} /> : null}
                </div>
              </Link>
            ))}
          </div>
        </>
      )}
      {canCreate ? <NewEventForm action={createEvent} kinds={KINDS} formats={FORMATS} features={FEATURES.filter((f) => !f.hidden)} clients={clients} /> : null}
    </Dash>
  );
}
