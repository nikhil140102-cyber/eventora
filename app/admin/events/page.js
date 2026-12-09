import Link from 'next/link';
import Dash from '@/components/Dash.js';
import { Alert, Badge, PageHead, Progress } from '@/components/ui.js';
import { createEvent } from '@/app/actions/admin.js';
import { guard } from '@/lib/guard.js';
import { can, clientChoices, clientFilter } from '@/lib/permissions.js';
import { db } from '@/lib/db.js';
import { fmt, FORMATS, formatLabel, formatOf } from '@/lib/format.js';
import NewEventForm from '@/components/NewEventForm.js';
import { KINDS, FEATURES } from '@/lib/features.js';

export const dynamic = 'force-dynamic';

export default async function EventsList({ searchParams }) {
  const sp = await searchParams;
  const user = await guard('event.edit', null);
  // An admin sees only the events of their own client(s); a Super Admin sees every client's events.
  const scope = await clientFilter(user.id);
  const events = await db.rows(
    `select d.*, p.stages, p.tasks, p.done_tasks, ev.kind, ev.kind_other, ev.format, c.name as client_name
       from v_event_dashboard d join v_event_plan p on p.event_id = d.event_id join events ev on ev.id = d.event_id join clients c on c.id = ev.client_id
      where ($1::uuid[] is null or ev.client_id = any($1::uuid[]))
      order by d.starts_at nulls last`,
    [scope]
  );
  const canCreate = await can(user.id, 'event.create');
  const clients = canCreate ? await clientChoices(user.id) : [];
  const showClient = scope === null || clients.length > 1;
  return (
    <Dash active="events">
      <PageHead title="Events" sub="Create an event, then work through its plan stage by stage.">{canCreate ? <a className="btn" href="#new" style={{ marginTop: 0 }}>+ New event</a> : null}</PageHead>
      <Alert error={sp.error} notice={sp.notice} />
      <div className="grid two">
        {events.map((e) => (
          <Link key={e.event_id} href={`/admin/events/${e.slug}`} style={{ color: 'inherit', textDecoration: 'none' }}>
            <div className="card hover flat">
              <div className="row between"><h2 style={{ margin: 0 }}>{e.title}</h2><Badge>{e.status}</Badge></div>
              <p className="muted small">{showClient ? <><b>{e.client_name}</b>{' · '}</> : null}{e.starts_at ? fmt(e.starts_at) : 'Date to be announced'}{` · ${formatLabel(e.format).replace(/ \(.*\)$/, '')}`}{e.kind === 'other' && e.kind_other ? ` · ${e.kind_other}` : ''}</p>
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
      {canCreate ? <NewEventForm action={createEvent} kinds={KINDS} formats={FORMATS} features={FEATURES.filter((f) => !f.hidden)} clients={clients} /> : null}
    </Dash>
  );
}
