import Link from 'next/link';
import { redirect } from 'next/navigation';
import Dash from '@/components/Dash.js';
import { Badge, PageHead } from '@/components/ui.js';
import { requireUser } from '@/lib/auth.js';
import { eventScope } from '@/lib/permissions.js';
import { db } from '@/lib/db.js';
import { fmt } from '@/lib/format.js';

export const dynamic = 'force-dynamic';

export default async function ClientHome() {
  const user = await requireUser();
  const scope = await eventScope(user.id, 'report.view');
  if (scope !== 'all' && scope.length === 0) redirect('/forbidden');
  const events = scope === 'all'
    ? await db.rows('select * from v_event_dashboard order by starts_at nulls last')
    : await db.rows('select * from v_event_dashboard where event_id = any($1::uuid[]) order by starts_at nulls last', [scope]);
  return (
    <Dash active="client">
      <PageHead title="Your events" sub={`Hello ${user.full_name || user.email}. This is the summary of the events we run for you.`} />
      {events.length === 0 ? <p className="card muted">No events yet.</p> : null}
      <div className="grid two">
        {events.map((e) => (
          <Link key={e.event_id} href={`/client/${e.slug}`} style={{ color: 'inherit', textDecoration: 'none' }}>
            <div className="card hover flat">
              <div className="row between"><h2 style={{ margin: 0 }}>{e.title}</h2><Badge>{e.status}</Badge></div>
              <p className="muted small">{e.starts_at ? fmt(e.starts_at) : 'Date to be announced'}</p>
              <div className="row" style={{ gap: 22, margin: '12px 0' }}>
                <div><b className="big">{e.registrations}</b><div className="muted small">registered</div></div>
                <div><b className="big">{e.attended}</b><div className="muted small">attended</div></div>
                <div><b className="big">{e.feedback_responses}</b><div className="muted small">feedback replies</div></div>
              </div>
              <span className="btn small">Open summary</span>
            </div>
          </Link>
        ))}
      </div>
    </Dash>
  );
}
