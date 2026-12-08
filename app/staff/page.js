import Link from 'next/link';
import { redirect } from 'next/navigation';
import Dash from '@/components/Dash.js';
import { Badge, PageHead, Progress } from '@/components/ui.js';
import { requireUser } from '@/lib/auth.js';
import { eventScope } from '@/lib/permissions.js';
import { db } from '@/lib/db.js';
import { fmt } from '@/lib/format.js';

export const dynamic = 'force-dynamic';

export default async function StaffHome() {
  const user = await requireUser();
  const scope = await eventScope(user.id, 'dashboard.view');
  if (scope !== 'all' && scope.length === 0) redirect('/forbidden');
  const events =
    scope === 'all'
      ? await db.rows('select * from v_event_dashboard order by starts_at nulls last')
      : await db.rows('select * from v_event_dashboard where event_id = any($1::uuid[]) order by starts_at nulls last', [scope]);
  return (
    <Dash active="staff">
      <PageHead title="Event day" sub="The events you can run. Open one to check people in and control polls." />
      <div className="grid two">
        {events.map((e) => (
          <Link key={e.event_id} href={`/staff/${e.slug}`} style={{ color: 'inherit', textDecoration: 'none' }}>
            <div className="card hover flat">
              <div className="row between"><h2 style={{ margin: 0 }}>{e.title}</h2><Badge>{e.status}</Badge></div>
              <p className="muted small">{e.starts_at ? fmt(e.starts_at) : 'Date to be announced'}</p>
              <div className="row" style={{ gap: 24, margin: '10px 0' }}>
                <div><b style={{ fontSize: '1.4rem' }}>{e.registrations}</b><div className="muted small">registered</div></div>
                <div><b style={{ fontSize: '1.4rem' }}>{e.attended}</b><div className="muted small">checked in</div></div>
                <div><b style={{ fontSize: '1.4rem' }}>{Math.max(0, e.confirmed)}</b><div className="muted small">still to arrive</div></div>
              </div>
              <Progress value={e.attended} max={e.attended + e.confirmed} />
            </div>
          </Link>
        ))}
      </div>
    </Dash>
  );
}
