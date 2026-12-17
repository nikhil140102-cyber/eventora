import Link from 'next/link';
import { redirect } from 'next/navigation';
import Dash from '@/components/Dash.js';
import { Badge, PageHead } from '@/components/ui.js';
import { requireUser } from '@/lib/auth.js';
import { eventScope } from '@/lib/permissions.js';
import { db } from '@/lib/db.js';
import { fmt } from '@/lib/format.js';

export const dynamic = 'force-dynamic';

// A cab or hotel vendor: the events they have been assigned to.
export default async function VendorHome() {
  const user = await requireUser();
  const scope = await eventScope(user.id, 'vendor.view');
  if (scope !== 'all' && scope.length === 0) redirect('/forbidden');
  const events = scope === 'all'
    ? await db.rows('select id, slug, title, status, starts_at, venue from events where deleted_at is null order by starts_at nulls last')
    : await db.rows('select id, slug, title, status, starts_at, venue from events where deleted_at is null and id = any($1::uuid[]) order by starts_at nulls last', [scope]);
  return (
    <Dash active="vendor">
      <PageHead title="Your events" sub={`Hello ${user.full_name || user.email}. Open an event to see the cab and hotel lists and to send your quote.`} />
      {events.length === 0 ? <p className="card muted">No events yet.</p> : null}
      <div className="grid two">
        {events.map((e) => (
          <Link key={e.id} href={`/vendor/${e.slug}`} style={{ color: 'inherit', textDecoration: 'none' }}>
            <div className="card hover flat">
              <div className="row between"><h2 style={{ margin: 0 }}>{e.title}</h2><Badge>{e.status}</Badge></div>
              <p className="muted small">{e.starts_at ? fmt(e.starts_at) : 'Date to be announced'}{e.venue ? ` · ${e.venue}` : ''}</p>
              <span className="btn small">Open</span>
            </div>
          </Link>
        ))}
      </div>
    </Dash>
  );
}
